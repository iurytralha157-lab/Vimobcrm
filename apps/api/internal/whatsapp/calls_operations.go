package whatsapp

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func evolutionCallIDFromResponse(result map[string]any) string {
	data := mapFromAny(result["data"])
	callID := strings.TrimSpace(stringFromAny(firstPresentAny(
		data["callId"], data["call_id"], mapFromAny(data["data"])["callId"],
	)))
	if len(callID) > 256 {
		return ""
	}
	return callID
}

func (repo Repository) startCall(
	ctx context.Context,
	tenantContext tenant.Context,
	conversationID string,
	input startCallRequest,
) (WhatsAppCall, error) {
	conversation, err := repo.GetConversationSnapshot(ctx, tenantContext, conversationID)
	if err != nil {
		return WhatsAppCall{}, err
	}
	if conversation.SessionID != input.ExpectedSessionID || nullableString(conversation.LeadID) != nullableString(input.ExpectedLeadID) ||
		conversation.RemoteJID != input.ExpectedRemoteJID {
		return WhatsAppCall{}, ErrConversationNotFound
	}
	if conversation.IsGroup || conversation.DeletedAt != nil ||
		conversation.SessionID == "" || conversation.RemoteJID == "" {
		return WhatsAppCall{}, ErrInvalidReference
	}
	if err := repo.requireCallFeature(ctx, tenantContext, conversation.SessionID); err != nil {
		return WhatsAppCall{}, err
	}
	if conversation.LeadID != nil {
		if err := requireWhatsAppQueuePoolClaim(ctx, repo.db.Pool(), tenantContext.OrganizationID, *conversation.LeadID, tenantContext.UserID); err != nil {
			return WhatsAppCall{}, err
		}
		attendance, err := repo.GetConversationAttendance(ctx, tenantContext, conversation.ID, attendanceInput{
			ExpectedLeadID: *conversation.LeadID, SendSessionID: conversation.SessionID,
		})
		if err != nil {
			return WhatsAppCall{}, err
		}
		if !attendance.Joined {
			return WhatsAppCall{}, ErrAttendanceRequired
		}
	}
	// The destination is read from the authorized conversation. A caller cannot
	// substitute an arbitrary phone or lead ID in the HTTP request.
	result, err := repo.functions.invokeEvolution(ctx, "call.start", map[string]any{
		"session_id": conversation.SessionID,
		"body":       map[string]any{"peerJid": conversation.RemoteJID},
	})
	if err != nil {
		return WhatsAppCall{}, err
	}
	providerCallID := evolutionCallIDFromResponse(result)
	if providerCallID == "" {
		return WhatsAppCall{}, fmt.Errorf("%w: provider started a call without returning an identity", ErrProviderOutcomeUnknown)
	}

	// The provider may have emitted CallState before its HTTP response arrived.
	// Preserve the event's state, and only adopt the card snapshot if it still
	// names the exact session/peer/lead observed before calling the provider.
	tx, err := repo.db.Pool().Begin(ctx)
	if err != nil {
		return WhatsAppCall{}, callStartPersistenceUnknown(err)
	}
	defer tx.Rollback(ctx)
	var currentLeadID *string
	var validBinding bool
	err = tx.QueryRow(ctx, `
		select c.lead_id::text,
		  c.organization_id = $1::uuid
		  and c.session_id = $2::uuid
		  and c.remote_jid = $3
		  and c.deleted_at is null
		  and coalesce(c.is_group, false) = false
		  and c.lead_id is not distinct from nullif($5,'')::uuid
		from public.whatsapp_conversations c
		where c.id = $4::uuid
	`, tenantContext.OrganizationID, conversation.SessionID,
		conversation.RemoteJID, conversation.ID, nullableString(conversation.LeadID)).Scan(
		&currentLeadID, &validBinding,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		validBinding = false
		err = nil
	}
	if err != nil {
		return WhatsAppCall{}, callStartPersistenceUnknown(err)
	}
	boundConversationID, boundLeadID := "", ""
	if validBinding {
		boundConversationID = conversation.ID
		boundLeadID = nullableString(conversation.LeadID)
	}
	var persistedID string
	err = tx.QueryRow(ctx, `
		insert into public.whatsapp_calls (
		  organization_id, session_id, operator_user_id,
		  provider_call_id, remote_jid, direction, state, source,
		  offered_at, last_event_at
		) values (
		  $1::uuid, $2::uuid, $3::uuid,
		  $4, $5, 'outgoing', 'outgoing', 'meowcaller', now(), now()
		)
		on conflict (session_id, provider_call_id) do update
		set operator_user_id = excluded.operator_user_id
		where whatsapp_calls.organization_id = excluded.organization_id
		  and (
		    whatsapp_calls.remote_jid = excluded.remote_jid
		    or exists (
		      select 1 from public.whatsapp_contact_identity_aliases alias
		      where alias.organization_id = excluded.organization_id
		        and alias.session_id = excluded.session_id
		        and alias.alias_jid = whatsapp_calls.remote_jid
		        and alias.canonical_jid = excluded.remote_jid
		    )
		  )
		  and whatsapp_calls.direction = 'outgoing'
		returning id::text
	`, tenantContext.OrganizationID, conversation.SessionID,
		tenantContext.UserID, providerCallID, conversation.RemoteJID).Scan(&persistedID)
	if errors.Is(err, pgx.ErrNoRows) {
		return WhatsAppCall{}, fmt.Errorf("%w: provider call identity conflict", ErrProviderOutcomeUnknown)
	}
	if err != nil {
		return WhatsAppCall{}, callStartPersistenceUnknown(err)
	}
	if boundConversationID != "" {
		if _, err := tx.Exec(ctx, `savepoint whatsapp_call_binding`); err != nil {
			return WhatsAppCall{}, callStartPersistenceUnknown(err)
		}
		_, bindErr := tx.Exec(ctx, `
			update public.whatsapp_calls
			set conversation_id = coalesce(conversation_id, $2::uuid),
			    lead_id = coalesce(lead_id, nullif($3,'')::uuid)
			where id = $1::uuid
		`, persistedID, boundConversationID, boundLeadID)
		if bindErr != nil {
			if _, err := tx.Exec(ctx, `rollback to savepoint whatsapp_call_binding`); err != nil {
				return WhatsAppCall{}, callStartPersistenceUnknown(errors.Join(bindErr, err))
			}
		}
		if _, err := tx.Exec(ctx, `release savepoint whatsapp_call_binding`); err != nil {
			return WhatsAppCall{}, callStartPersistenceUnknown(err)
		}
	}
	if _, err := tx.Exec(ctx, `savepoint whatsapp_call_timeline`); err != nil {
		return WhatsAppCall{}, callStartPersistenceUnknown(err)
	}
	if timelineErr := updateWhatsAppCallTimeline(ctx, tx, persistedID); timelineErr != nil {
		// The call row is more important than a timeline projection. A later
		// CallState callback retries the same deterministic timeline ID.
		if _, err := tx.Exec(ctx, `rollback to savepoint whatsapp_call_timeline`); err != nil {
			return WhatsAppCall{}, callStartPersistenceUnknown(errors.Join(timelineErr, err))
		}
	}
	if _, err := tx.Exec(ctx, `release savepoint whatsapp_call_timeline`); err != nil {
		return WhatsAppCall{}, callStartPersistenceUnknown(err)
	}
	if err := tx.Commit(ctx); err != nil {
		return WhatsAppCall{}, callStartPersistenceUnknown(err)
	}
	call, err := repo.ownedCall(ctx, tenantContext, persistedID)
	if err != nil {
		return WhatsAppCall{}, callStartPersistenceUnknown(err)
	}
	return call, nil
}

func callStartPersistenceUnknown(err error) error {
	return fmt.Errorf("%w: call started but its CRM persistence requires reconciliation: %v", ErrProviderOutcomeUnknown, err)
}

func nullableString(value *string) string {
	if value == nil {
		return ""
	}
	return *value
}

func (repo Repository) callAction(
	ctx context.Context,
	tenantContext tenant.Context,
	callID string,
	action string,
) (WhatsAppCall, error) {
	if !stringIn(action, "accept", "reject", "end") {
		return WhatsAppCall{}, ErrInvalidInput
	}
	call, err := repo.ownedCall(ctx, tenantContext, callID)
	if err != nil {
		return WhatsAppCall{}, err
	}
	if err := repo.requireCallFeature(ctx, tenantContext, call.SessionID); err != nil {
		return WhatsAppCall{}, err
	}
	if action == "end" {
		if call.OperatorUserID == nil || *call.OperatorUserID != tenantContext.UserID || stringIn(call.State, "rejected", "failed") {
			return WhatsAppCall{}, ErrInvalidReference
		}
		if call.State == "ended" {
			return call, nil
		}
	} else if call.Direction != "incoming" || !stringIn(call.State, "incoming", "ringing") {
		return WhatsAppCall{}, ErrInvalidReference
	}
	claimToken := ""
	if action == "accept" {
		err = repo.db.Pool().QueryRow(ctx, `
			update public.whatsapp_calls
			set operator_user_id = $3::uuid,
			    answer_claim_token = gen_random_uuid(),
			    answer_claimed_at = now()
			where id = $1::uuid
			  and organization_id = $2::uuid
			  and session_id = $4::uuid
			  and provider_call_id = $5
			  and state in ('incoming', 'ringing')
			  and answer_claim_token is null
			returning answer_claim_token::text
		`, call.ID, tenantContext.OrganizationID, tenantContext.UserID,
			call.SessionID, call.ProviderCallID).Scan(&claimToken)
		if errors.Is(err, pgx.ErrNoRows) {
			return WhatsAppCall{}, ErrCallAlreadyClaimed
		}
		if err != nil {
			return WhatsAppCall{}, err
		}
	}
	providerResult, err := repo.functions.invokeEvolution(ctx, "call."+action, map[string]any{
		"session_id": call.SessionID,
		"body":       map[string]any{"callId": call.ProviderCallID},
	})
	if err != nil {
		if action == "end" {
			// A remote termination or another successful end request can close
			// the call while this request is in flight.
			if latest, readErr := repo.ownedCall(ctx, tenantContext, callID); readErr == nil && latest.State == "ended" {
				return latest, nil
			}
		}
		if errors.Is(err, ErrProviderOutcomeUnknown) && stringIn(action, "end", "reject") {
			if stateErr := repo.setCallActionState(ctx, call.ID, tenantContext.OrganizationID, "outcome_unknown", nil); stateErr != nil {
				return WhatsAppCall{}, errors.Join(err, stateErr)
			}
		}
		if claimToken != "" && !errors.Is(err, ErrProviderOutcomeUnknown) {
			_, _ = repo.db.Pool().Exec(ctx, `
				update public.whatsapp_calls
				set operator_user_id = null,
				    answer_claim_token = null,
				    answer_claimed_at = null
				where id = $1::uuid and answer_claim_token = $2::uuid
				  and state in ('incoming','ringing')
			`, call.ID, claimToken)
		}
		return WhatsAppCall{}, err
	}
	if stringIn(action, "end", "reject") {
		state, endedAt := evolutionCallActionState(providerResult, call.ProviderCallID, action, time.Now())
		if err := repo.setCallActionState(ctx, call.ID, tenantContext.OrganizationID, state, endedAt); err != nil {
			return WhatsAppCall{}, err
		}
	}
	return repo.ownedCall(ctx, tenantContext, call.ID)
}

func evolutionCallActionState(result map[string]any, providerCallID, action string, now time.Time) (string, *time.Time) {
	view := mapFromAny(result["data"])
	if stringFromAny(view["state"]) == "" {
		view = mapFromAny(view["data"])
	}
	state := strings.TrimSpace(stringFromAny(view["state"]))
	if action == "end" && state == "ended" && providerCallID != "" && stringFromAny(view["callId"]) == providerCallID {
		endedAt, err := time.Parse(time.RFC3339Nano, stringFromAny(view["occurredAt"]))
		if err == nil && !endedAt.IsZero() && !endedAt.After(now.Add(5*time.Minute)) {
			return "ended", &endedAt
		}
	}
	if state == "outcome_unknown" {
		return state, nil
	}
	return action + "_pending", nil
}

func (repo Repository) setCallActionState(
	ctx context.Context,
	callID string,
	organizationID string,
	state string,
	endedAt *time.Time,
) error {
	if !stringIn(state, "end_pending", "reject_pending", "outcome_unknown", "ended") || (state == "ended") != (endedAt != nil) {
		return ErrInvalidInput
	}
	tx, err := repo.db.Pool().Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	var storedID string
	err = tx.QueryRow(ctx, `
		update public.whatsapp_calls
		set state = $3,
		    ended_at = coalesce(ended_at, $4::timestamptz),
		    reason = case when $3 = 'ended' then null else reason end,
		    answer_claim_token = case when $3 = 'ended' then null else answer_claim_token end,
		    last_event_at = greatest(last_event_at, $4::timestamptz)
		where id = $1::uuid and organization_id = $2::uuid
		  and state not in ('rejected','ended','failed')
		  and (
		    $3 = 'ended'
		    or state in ('incoming','outgoing','ringing','active')
		    or state = $3
		    or ($3 = 'outcome_unknown' and state in ('end_pending','reject_pending'))
		  )
		returning id::text
	`, callID, organizationID, state, endedAt).Scan(&storedID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}
	if err := updateWhatsAppCallTimeline(ctx, tx, storedID); err != nil {
		return err
	}
	return tx.Commit(ctx)
}
