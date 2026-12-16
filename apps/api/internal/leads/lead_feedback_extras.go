package leads

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"sort"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

// A feedback may carry what the person recorded or attached with it (audio,
// images) and the colleagues it mentions. The files are ordinary lead
// attachments, uploaded by the existing route before the feedback is saved;
// the feedback only points at them. A mentioned colleague is warned inside the
// CRM, and only someone who can open the lead may be mentioned.
const (
	maxLeadFeedbackAttachments = 6
	maxLeadFeedbackMentions    = 10
	leadMentionCandidateLimit  = 300
)

// leadFeedbackRefusal is a feedback the account does not accept as sent. The
// message is written for the person on the screen.
type leadFeedbackRefusal struct{ code, message string }

func (refusal leadFeedbackRefusal) Error() string { return refusal.message }

var errLeadMentionsUnavailable = errors.New("lead mentions are unavailable")

type leadFeedbackAttachment struct {
	ID       string `json:"id"`
	FileName string `json:"file_name"`
	FileType string `json:"file_type,omitempty"`
	FileSize *int64 `json:"file_size,omitempty"`
}

type leadFeedbackMention struct {
	UserID string `json:"user_id"`
	Name   string `json:"name"`
}

// LeadMentionCandidate is a colleague who can be mentioned in a lead.
type LeadMentionCandidate struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatar_url"`
}

// normalizeFeedbackReferences keeps the order the person chose, without
// repetition, and refuses a list longer than the screen offers.
func normalizeFeedbackReferences(values []string, limit int, label string) ([]string, error) {
	if len(values) == 0 {
		return nil, nil
	}
	seen := make(map[string]bool, len(values))
	references := make([]string, 0, len(values))
	for _, value := range values {
		id, valid := normalizeUUID(value)
		if !valid {
			return nil, fmt.Errorf("%w: feedback %s must be UUIDs", ErrInvalidInput, label)
		}
		if seen[id] {
			continue
		}
		seen[id] = true
		references = append(references, id)
	}
	if len(references) > limit {
		return nil, fmt.Errorf("%w: feedback accepts at most %d %s", ErrInvalidInput, limit, label)
	}
	return references, nil
}

// feedbackExtrasDigest identifies a command that carries attachments or
// mentions. The order of the lists does not change what was asked.
func feedbackExtrasDigest(leadID, kind, content string, attachments, mentions []string) string {
	sorted := func(values []string) []string {
		copied := append([]string{}, values...)
		sort.Strings(copied)
		return copied
	}
	raw, _ := json.Marshal(struct {
		Version     string   `json:"version"`
		LeadID      string   `json:"lead"`
		Kind        string   `json:"kind"`
		Content     string   `json:"content"`
		Attachments []string `json:"attachments"`
		Mentions    []string `json:"mentions"`
	}{"lead-feedback:v3", leadID, kind, content, sorted(attachments), sorted(mentions)})
	digest := sha256.Sum256(raw)
	return hex.EncodeToString(digest[:])
}

// feedbackAttachmentLabel is the text of a feedback sent with files and no
// words, so every reader of the lead history still has something to show.
func feedbackAttachmentLabel(attachments []leadFeedbackAttachment) string {
	audios, images := 0, 0
	for _, attachment := range attachments {
		switch attachment.FileType {
		case "audio":
			audios++
		case "image":
			images++
		}
	}
	total := len(attachments)
	switch {
	case total == 0:
		return ""
	case audios == total && total == 1:
		return "Áudio gravado"
	case audios == total:
		return fmt.Sprintf("%d áudios gravados", total)
	case images == total && total == 1:
		return "Imagem anexada"
	case images == total:
		return fmt.Sprintf("%d imagens anexadas", total)
	case total == 1:
		return "Arquivo anexado"
	default:
		return fmt.Sprintf("%d arquivos anexados", total)
	}
}

// loadLeadFeedbackAttachments reads the files the feedback points at. Every
// one of them must belong to this lead.
func loadLeadFeedbackAttachments(ctx context.Context, tx pgx.Tx, organizationID, leadID string, ids []string) ([]leadFeedbackAttachment, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	rows, err := tx.Query(ctx, `select la.id::text, la.file_name, coalesce(la.file_type, ''), la.file_size::bigint
		from public.lead_attachments la
		join public.leads l on l.id = la.lead_id
		where l.organization_id = $1::uuid and la.lead_id = $2::uuid and la.id = any($3::uuid[])`, organizationID, leadID, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	found := make(map[string]leadFeedbackAttachment, len(ids))
	for rows.Next() {
		var attachment leadFeedbackAttachment
		if err := rows.Scan(&attachment.ID, &attachment.FileName, &attachment.FileType, &attachment.FileSize); err != nil {
			return nil, err
		}
		found[attachment.ID] = attachment
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	attachments := make([]leadFeedbackAttachment, 0, len(ids))
	for _, id := range ids {
		attachment, ok := found[id]
		if !ok {
			return nil, leadFeedbackRefusal{"lead_feedback_attachment_refused", "Um dos anexos não está mais neste lead. Anexe de novo e registre o feedback."}
		}
		attachments = append(attachments, attachment)
	}
	return attachments, nil
}

type leadMentionMember struct {
	id, name, role string
	avatar         *string
}

// leadReadableByMember says whether a member of the account opens this lead
// with the permissions that person has now: the same rule the lead card uses.
func leadReadableByMember(ctx context.Context, tx pgx.Tx, resolver transactionalTenantResolver, organizationID, leadID string, member leadMentionMember) (bool, error) {
	canViewAll, canViewTeam, canViewOwn := member.role == "owner" || member.role == "admin", false, false
	if !canViewAll {
		resolved, err := resolver.ResolveInTx(ctx, tx, member.id, organizationID)
		if errors.Is(err, tenant.ErrOrganizationAccessDenied) || errors.Is(err, tenant.ErrUserInactive) ||
			errors.Is(err, tenant.ErrUserProfileNotFound) || errors.Is(err, tenant.ErrOrganizationNotFound) {
			return false, nil
		}
		if err != nil {
			return false, err
		}
		if resolved.OrganizationID != organizationID || resolved.UserID != member.id {
			return false, nil
		}
		canViewAll = canViewAllLeads(resolved)
		canViewTeam = resolved.HasPermission(permissions.LeadViewTeam)
		canViewOwn = resolved.HasPermission(permissions.LeadViewOwn)
	}
	var readable bool
	err := tx.QueryRow(ctx, `select exists (
		select 1 from public.leads l
		where l.organization_id = $1::uuid and l.id = $5::uuid
		  and `+leadVisibilitySQL("$2", "$3", "$4", canViewOwn)+`)`,
		organizationID, canViewAll, member.id, canViewTeam, leadID).Scan(&readable)
	return readable, err
}

const leadMentionMembersSQL = `select account.id::text, coalesce(nullif(btrim(account.name), ''), 'Pessoa da equipe'),
		lower(btrim(coalesce(member.role, ''))), nullif(btrim(coalesce(account.avatar_url, '')), '')
	from public.organization_members member
	join public.users account on account.id = member.user_id and coalesce(account.is_active, false)
	where member.organization_id = $1::uuid and member.is_active and member.deleted_at is null`

// resolveLeadFeedbackMentions checks, inside the command, that every mentioned
// person is in the account and opens the lead. Nobody is warned about a lead
// they cannot see.
func resolveLeadFeedbackMentions(ctx context.Context, tx pgx.Tx, resolver transactionalTenantResolver, actor tenant.Context, leadID string, ids []string) ([]leadFeedbackMention, error) {
	if len(ids) == 0 {
		return nil, nil
	}
	if resolver == nil {
		return nil, errLeadMentionsUnavailable
	}
	rows, err := tx.Query(ctx, leadMentionMembersSQL+` and member.user_id = any($2::uuid[])`, actor.OrganizationID, ids)
	if err != nil {
		return nil, err
	}
	members := make(map[string]leadMentionMember, len(ids))
	for rows.Next() {
		var member leadMentionMember
		if err := rows.Scan(&member.id, &member.name, &member.role, &member.avatar); err != nil {
			rows.Close()
			return nil, err
		}
		members[member.id] = member
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	mentions := make([]leadFeedbackMention, 0, len(ids))
	for _, id := range ids {
		if id == actor.UserID {
			return nil, leadFeedbackRefusal{"lead_feedback_mention_refused", "Não dá para mencionar você mesmo. Tire a menção e registre de novo."}
		}
		member, ok := members[id]
		if !ok {
			return nil, leadFeedbackRefusal{"lead_feedback_mention_refused", "Uma das pessoas mencionadas não está mais ativa na conta. Tire a menção e registre de novo."}
		}
		readable, err := leadReadableByMember(ctx, tx, resolver, actor.OrganizationID, leadID, member)
		if err != nil {
			return nil, err
		}
		if !readable {
			return nil, leadFeedbackRefusal{"lead_feedback_mention_refused", member.name + " não tem acesso a este lead. Tire a menção ou transfira o lead antes de registrar."}
		}
		mentions = append(mentions, leadFeedbackMention{UserID: member.id, Name: member.name})
	}
	return mentions, nil
}

// ListLeadMentionCandidates lists the colleagues the actor may mention in this
// lead: active members of the account who can open it.
func (repo Repository) ListLeadMentionCandidates(ctx context.Context, actor tenant.Context, resolver transactionalTenantResolver, leadID string) ([]LeadMentionCandidate, error) {
	leadID, valid := normalizeUUID(leadID)
	if !valid {
		return nil, ErrLeadNotFound
	}
	if resolver == nil || repo.db == nil {
		return nil, errLeadMentionsUnavailable
	}
	if err := repo.ensureLeadVisible(ctx, actor, leadID); err != nil {
		return nil, err
	}
	tx, err := repo.db.Pool().BeginTx(ctx, pgx.TxOptions{AccessMode: pgx.ReadOnly})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, leadMentionMembersSQL+` and member.user_id <> $2::uuid
		order by lower(coalesce(account.name, '')), account.id limit $3`, actor.OrganizationID, actor.UserID, leadMentionCandidateLimit)
	if err != nil {
		return nil, err
	}
	members := []leadMentionMember{}
	for rows.Next() {
		var member leadMentionMember
		if err := rows.Scan(&member.id, &member.name, &member.role, &member.avatar); err != nil {
			rows.Close()
			return nil, err
		}
		members = append(members, member)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	candidates := make([]LeadMentionCandidate, 0, len(members))
	for _, member := range members {
		readable, err := leadReadableByMember(ctx, tx, resolver, actor.OrganizationID, leadID, member)
		if err != nil {
			return nil, err
		}
		if readable {
			candidates = append(candidates, LeadMentionCandidate{ID: member.id, Name: member.name, AvatarURL: member.avatar})
		}
	}
	return candidates, nil
}

// feedbackMentionExcerpt is the part of the feedback shown in the warning.
func feedbackMentionExcerpt(content string) string {
	content = strings.Join(strings.Fields(content), " ")
	if utf8.RuneCountInString(content) <= 140 {
		return content
	}
	return string([]rune(content)[:139]) + "…"
}

type leadFeedbackNotice struct{ ID, UserID string }

// notifyLeadFeedbackMentions warns each mentioned person inside the CRM. A
// warning the notification table refuses does not undo the feedback.
func notifyLeadFeedbackMentions(ctx context.Context, tx pgx.Tx, actor tenant.Context, leadID, leadName, activityID, content string, mentions []leadFeedbackMention) ([]leadFeedbackNotice, error) {
	if len(mentions) == 0 {
		return nil, nil
	}
	var actorName string
	if err := tx.QueryRow(ctx, `select coalesce(nullif(btrim(name), ''), 'Alguém da equipe') from public.users where id = $1::uuid`, actor.UserID).Scan(&actorName); err != nil {
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, err
		}
		actorName = "Alguém da equipe"
	}
	if strings.TrimSpace(leadName) == "" {
		leadName = "sem nome"
	}
	title := actorName + " mencionou você"
	body := "No lead " + leadName + ": " + feedbackMentionExcerpt(content)
	notices := make([]leadFeedbackNotice, 0, len(mentions))
	for _, mention := range mentions {
		// The mention reaches the person in the notification center and by push.
		metadata, err := json.Marshal(applyNotificationDispatchMetadata(map[string]any{
			"dedupe_key":  "lead_mention:" + activityID + ":" + mention.UserID,
			"activity_id": activityID,
			"actor_id":    actor.UserID,
			"actor_name":  actorName,
		}, "lead_mention", []string{"push"}))
		if err != nil {
			return nil, err
		}
		attempt, err := tx.Begin(ctx)
		if err != nil {
			return nil, err
		}
		var id string
		err = attempt.QueryRow(ctx, `insert into public.notifications (
			organization_id, user_id, title, content, body, type, channel, lead_id, target_url, metadata
			) values ($1::uuid, $2::uuid, $3, $4, $4, 'lead_mention', 'in_app', $5::uuid,
			'/crm/pipelines?lead=' || $5::text, $6::jsonb)
			returning id::text`, actor.OrganizationID, mention.UserID, title, body, leadID, string(metadata)).Scan(&id)
		if err != nil {
			if rollbackErr := attempt.Rollback(ctx); rollbackErr != nil {
				return nil, rollbackErr
			}
			if ctx.Err() != nil {
				return nil, ctx.Err()
			}
			continue
		}
		if err := attempt.Commit(ctx); err != nil {
			return nil, err
		}
		notices = append(notices, leadFeedbackNotice{ID: id, UserID: mention.UserID})
	}
	return notices, nil
}

// feedbackExtrasMetadata is what the lead history reads to show the files and
// the mentions of a feedback.
func feedbackExtrasMetadata(attachments []leadFeedbackAttachment, mentions []leadFeedbackMention, generatedContent bool) map[string]any {
	metadata := map[string]any{}
	if len(attachments) > 0 {
		metadata["attachments"] = attachments
	}
	if len(mentions) > 0 {
		metadata["mentions"] = mentions
	}
	if generatedContent {
		metadata["content_generated"] = true
	}
	return metadata
}
