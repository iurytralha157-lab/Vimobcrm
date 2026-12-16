package leads

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/realtime"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

var ErrLeadFeedbackConflict = errors.New("feedback command has different input")
var ErrLeadFeedbackStorageUnavailable = errors.New("feedback command receipt storage is unavailable")

type LeadFeedbackRequest struct {
	CommandID string `json:"commandId"`
	Content   string `json:"content"`
	// Kind is what the user is logging: "note" (default), "call" or "message".
	// It becomes the activity type, so the lead history files it in the right tab.
	Kind string `json:"kind,omitempty"`
	// AttachmentIDs are lead attachments (audio, images) already uploaded for
	// this lead that belong to this feedback. With them the text is optional.
	AttachmentIDs []string `json:"attachmentIds,omitempty"`
	// Mentions are the colleagues named in the text. Each one is warned in the
	// CRM and must be able to open the lead.
	Mentions []string `json:"mentions,omitempty"`
}

type leadFeedbackInput struct {
	commandID, content, kind string
	attachmentIDs, mentions  []string
	// mentionResolver reads the permissions of a mentioned colleague. It is
	// not part of what the person asked, so it is not part of the digest.
	mentionResolver transactionalTenantResolver
}

func (input leadFeedbackInput) hasExtras() bool {
	return len(input.attachmentIDs) > 0 || len(input.mentions) > 0
}

// digest keeps the identity plain feedback always had, so receipts written
// before attachments and mentions existed still replay.
func (input leadFeedbackInput) digest(leadID string) string {
	if input.hasExtras() {
		return feedbackExtrasDigest(leadID, input.kind, input.content, input.attachmentIDs, input.mentions)
	}
	return feedbackCommandDigest(leadID, input.kind, input.content)
}

var leadFeedbackKinds = map[string]bool{"note": true, "call": true, "message": true}

type LeadFeedbackReceipt struct {
	CommandID  string    `json:"commandId"`
	LeadID     string    `json:"leadId"`
	ActivityID string    `json:"activityId"`
	RecordedAt time.Time `json:"recordedAt"`
}

type leadFeedbackResult struct {
	receipt                         LeadFeedbackReceipt
	pipelineID, stageID, assigneeID string
	// notices are the warnings created for the mentioned people in this call.
	notices []leadFeedbackNotice
}

func (request LeadFeedbackRequest) Validate() (leadFeedbackInput, error) {
	commandID, valid := normalizeUUID(request.CommandID)
	content := strings.TrimSpace(request.Content)
	attachmentIDs, err := normalizeFeedbackReferences(request.AttachmentIDs, maxLeadFeedbackAttachments, "attachments")
	if err != nil {
		return leadFeedbackInput{}, err
	}
	mentions, err := normalizeFeedbackReferences(request.Mentions, maxLeadFeedbackMentions, "mentions")
	if err != nil {
		return leadFeedbackInput{}, err
	}
	// A feedback says something: words, or at least one file.
	if !valid || (content == "" && len(attachmentIDs) == 0) || !utf8.ValidString(content) || utf8.RuneCountInString(content) > 2_000 {
		return leadFeedbackInput{}, fmt.Errorf("%w: feedback command and content are required", ErrInvalidInput)
	}
	kind := strings.TrimSpace(request.Kind)
	if kind == "" {
		kind = "note"
	}
	if !leadFeedbackKinds[kind] {
		return leadFeedbackInput{}, fmt.Errorf("%w: feedback kind must be note, call or message", ErrInvalidInput)
	}
	return leadFeedbackInput{commandID: commandID, content: content, kind: kind, attachmentIDs: attachmentIDs, mentions: mentions}, nil
}

func feedbackCommandDigest(leadID, kind, content string) string {
	// The actor and organization are part of the receipt's primary key. Persist
	// only this digest; personal text remains solely in its normal CRM records.
	// Notes keep the v1 digest so receipts written before kinds existed still replay.
	parts := []string{"lead-feedback:v1", leadID, content}
	if kind != "note" {
		parts = []string{"lead-feedback:v2", leadID, kind, content}
	}
	raw, _ := json.Marshal(parts)
	digest := sha256.Sum256(raw)
	return hex.EncodeToString(digest[:])
}

func (handler Handler) RecordFeedback(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	request, ok := httpserver.DecodeJSONValue[LeadFeedbackRequest](w, r, 1<<16)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	input.mentionResolver = handler.mentionResolver
	result, err := handler.repo.RecordFeedback(r.Context(), actor, r.PathValue("id"), input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	for _, notice := range result.notices {
		handler.publisher.Publish(realtime.NewEvent("notification.created", actor.OrganizationID, actor.UserID, map[string]any{
			"notificationId": notice.ID, "userId": notice.UserID, "type": "lead_mention", "leadId": result.receipt.LeadID,
		}))
	}
	// Every confirmed ACK can reconcile a lost response through the existing
	// invalidation event. Replays never append another activity or notification.
	handler.publishLeadEvent(actor, "lead.updated", result.receipt.LeadID, map[string]any{
		"pipelineId": result.pipelineID, "stageId": result.stageID, "assignedUserId": result.assigneeID,
	})
	httpserver.WriteJSON(w, http.StatusOK, map[string]LeadFeedbackReceipt{"data": result.receipt})
}

// ListMentionCandidates answers who can be mentioned in a feedback of this lead.
func (handler Handler) ListMentionCandidates(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	candidates, err := handler.repo.ListLeadMentionCandidates(r.Context(), actor, handler.mentionResolver, r.PathValue("id"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string][]LeadMentionCandidate{"data": candidates})
}

func (repo Repository) RecordFeedback(ctx context.Context, actor tenant.Context, leadID string, input leadFeedbackInput) (leadFeedbackResult, error) {
	if repo.db == nil {
		return leadFeedbackResult{}, ErrLeadFeedbackStorageUnavailable
	}
	return repo.recordFeedbackWithBegin(ctx, actor, leadID, input, repo.db.Pool().Begin)
}

func (repo Repository) recordFeedbackWithBegin(ctx context.Context, actor tenant.Context, leadID string, input leadFeedbackInput, begin func(context.Context) (pgx.Tx, error)) (leadFeedbackResult, error) {
	leadID, valid := normalizeUUID(leadID)
	if !valid {
		return leadFeedbackResult{}, ErrLeadNotFound
	}
	if !actor.IsOrganizationMember() {
		return leadFeedbackResult{}, tenant.ErrOrganizationAccessDenied
	}
	resolver := input.mentionResolver
	input, err := (LeadFeedbackRequest{CommandID: input.commandID, Content: input.content, Kind: input.kind,
		AttachmentIDs: input.attachmentIDs, Mentions: input.mentions}).Validate()
	if err != nil {
		return leadFeedbackResult{}, err
	}
	tx, err := begin(ctx)
	if err != nil {
		return leadFeedbackResult{}, err
	}
	defer tx.Rollback(ctx)
	// Keep the established lead -> receipt -> activity lock order. Revalidate
	// current access even for an already committed command; a receipt grants none.
	current, err := repo.getLeadSnapshotForUpdate(ctx, tx, actor.OrganizationID, leadID)
	if err != nil {
		return leadFeedbackResult{}, err
	}
	if isQueuePoolSnapshot(current) {
		return leadFeedbackResult{}, ErrQueuePoolConflict
	}
	if !canProgressLeadSnapshot(actor, current) {
		return leadFeedbackResult{}, tenant.ErrOrganizationAccessDenied
	}
	digest := input.digest(leadID)
	receipt, replayed, err := claimLeadFeedbackReceipt(ctx, tx, actor, leadID, input.commandID, digest)
	if err != nil {
		return leadFeedbackResult{}, err
	}
	var notices []leadFeedbackNotice
	if !replayed {
		// What the feedback points at is checked before anything is written.
		attachments, err := loadLeadFeedbackAttachments(ctx, tx, actor.OrganizationID, leadID, input.attachmentIDs)
		if err != nil {
			return leadFeedbackResult{}, err
		}
		mentions, err := resolveLeadFeedbackMentions(ctx, tx, resolver, actor, leadID, input.mentions)
		if err != nil {
			return leadFeedbackResult{}, err
		}
		generatedContent := input.content == ""
		if generatedContent {
			input.content = feedbackAttachmentLabel(attachments)
		}
		updated, err := tx.Exec(ctx, `update public.leads set feedback=$3, updated_at=now()
			where organization_id=$1::uuid and id=$2::uuid`, actor.OrganizationID, leadID, input.content)
		if err != nil {
			return leadFeedbackResult{}, err
		}
		if updated.RowsAffected() != 1 {
			return leadFeedbackResult{}, ErrLeadNotFound
		}
		if current.Data["feedback"] != input.content {
			if _, err := tx.Exec(ctx, `insert into public.audit_logs
				(organization_id,user_id,action,entity_type,entity_id,old_data,new_data)
				values($1::uuid,$2::uuid,'update','lead',$3::uuid,$4::jsonb,$5::jsonb)`,
				actor.OrganizationID, actor.UserID, leadID,
				jsonb(map[string]any{"feedback": current.Data["feedback"]}), jsonb(map[string]any{"feedback": input.content})); err != nil {
				return leadFeedbackResult{}, err
			}
		}
		if err := tx.QueryRow(ctx, `insert into public.activities
			(organization_id,lead_id,user_id,type,content,metadata)
			values($1::uuid,$2::uuid,$3::uuid,$5::text,$4,'{"kind":"feedback","origin":"lead_update"}'::jsonb||jsonb_build_object('feedback_kind',$5::text))
			returning id::text,created_at`, actor.OrganizationID, leadID, actor.UserID, input.content, input.kind).Scan(&receipt.ActivityID, &receipt.RecordedAt); err != nil {
			return leadFeedbackResult{}, err
		}
		if _, valid := normalizeUUID(receipt.ActivityID); !valid || receipt.RecordedAt.IsZero() {
			return leadFeedbackResult{}, ErrLeadFeedbackStorageUnavailable
		}
		if extras := feedbackExtrasMetadata(attachments, mentions, generatedContent); len(extras) > 0 {
			described, err := tx.Exec(ctx, `update public.activities set metadata = coalesce(metadata, '{}'::jsonb) || $3::jsonb
				where organization_id=$1::uuid and id=$2::uuid`, actor.OrganizationID, receipt.ActivityID, jsonb(extras))
			if err != nil {
				return leadFeedbackResult{}, err
			}
			if described.RowsAffected() != 1 {
				return leadFeedbackResult{}, ErrLeadFeedbackStorageUnavailable
			}
		}
		if notices, err = notifyLeadFeedbackMentions(ctx, tx, actor, leadID, current.Name, receipt.ActivityID, input.content, mentions); err != nil {
			return leadFeedbackResult{}, err
		}
		if err := completeLeadFeedbackReceipt(ctx, tx, actor, receipt, digest); err != nil {
			return leadFeedbackResult{}, err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return leadFeedbackResult{}, err // Preserve the command identity on an uncertain outcome.
	}
	return leadFeedbackResult{receipt: receipt, pipelineID: current.PipelineID, stageID: current.StageID, assigneeID: current.AssignedUserID, notices: notices}, nil
}
