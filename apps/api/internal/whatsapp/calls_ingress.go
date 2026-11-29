package whatsapp

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

func (repo Repository) applyEvolutionCallWebhook(
	ctx context.Context,
	tx pgx.Tx,
	session evolutionWebhookSession,
	eventType string,
	payload []byte,
) (bool, error) {
	kind := evolutionCallEventKind(eventType)
	if kind == "" {
		return false, nil
	}
	if kind == "recording" {
		event, err := parseEvolutionCallRecording(payload)
		if err != nil {
			return true, err
		}
		if !stringIn(event.InstanceID, session.InstanceID, session.InstanceName) {
			return true, errors.New("Evolution call recording instance identity changed")
		}
		var callID string
		status := "pending"
		if event.Status == "failed" {
			status = "failed"
		}
		err = tx.QueryRow(ctx, `
			update public.whatsapp_calls
			set recording_status = case when recording_status in ('ready', 'partial') then recording_status else $4 end,
			    recording_manifest = $5::jsonb,
			    recording_provider_status = $6,
			    recording_next_attempt_at = case when $4 = 'pending' then now() else null end,
			    recording_error = case when $4 = 'failed' then 'provider_recording_failed' else null end
			where organization_id = $1::uuid
			  and session_id = $2::uuid
			  and provider_call_id = $3
			  and recording_provider_status is null
			returning id::text
		`, session.OrganizationID, session.ID, event.CallID, status, encodeCallRecordingManifest(event.Channels), event.Status).Scan(&callID)
		if errors.Is(err, pgx.ErrNoRows) {
			// A replay must preserve the recording lease and result. A manifest
			// that arrived before its call row uses the durable webhook retry.
			var exists bool
			err = tx.QueryRow(ctx, `
				select exists(select 1 from public.whatsapp_calls
				  where organization_id = $1::uuid and session_id = $2::uuid and provider_call_id = $3)
			`, session.OrganizationID, session.ID, event.CallID).Scan(&exists)
			if err != nil || exists {
				return true, err
			}
			return true, errCallStateNotYetReceived
		}
		if err != nil {
			return true, err
		}
		if err := updateWhatsAppCallTimeline(ctx, tx, callID); err != nil {
			return true, err
		}
		return true, nil
	}

	event, err := parseEvolutionCallState(payload)
	if err != nil {
		return true, err
	}
	if !stringIn(event.InstanceID, session.InstanceID, session.InstanceName) {
		return true, errors.New("Evolution call state instance identity changed")
	}
	var enabled bool
	err = tx.QueryRow(ctx, `
		select lower(coalesce(advanced_settings->>'whatsapp_calls_enabled', 'false')) in ('true','1')
		from public.whatsapp_sessions
		where organization_id = $1::uuid and id = $2::uuid and provider = 'evolution_go'
	`, session.OrganizationID, session.ID).Scan(&enabled)
	if err != nil {
		return true, err
	}
	if !enabled {
		// Disabling calls blocks new calls, but final state callbacks must still
		// close an already captured call and its recording.
		var exists bool
		err = tx.QueryRow(ctx, `
			select exists(select 1 from public.whatsapp_calls
			  where organization_id = $1::uuid and session_id = $2::uuid and provider_call_id = $3)
		`, session.OrganizationID, session.ID, event.CallID).Scan(&exists)
		if err != nil || !exists {
			return true, err
		}
	}

	var callID, previousState, previousDirection, previousPeer string
	var previousAt time.Time
	err = tx.QueryRow(ctx, `
		select id::text, state, direction, remote_jid, last_event_at
		from public.whatsapp_calls
		where organization_id = $1::uuid and session_id = $2::uuid and provider_call_id = $3
		for update
	`, session.OrganizationID, session.ID, event.CallID).Scan(
		&callID, &previousState, &previousDirection, &previousPeer, &previousAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		conversationID, leadID, bindingErr := findCallConversationAtIngress(ctx, tx, session, event.PeerJID)
		if bindingErr != nil {
			return true, bindingErr
		}
		err = tx.QueryRow(ctx, `
			insert into public.whatsapp_calls (
			  organization_id, session_id, conversation_id, lead_id,
			  provider_call_id, remote_jid, direction, state, source,
			  reason, offered_at, answered_at, ended_at, last_event_at
			) values (
			  $1::uuid, $2::uuid, nullif($3,'')::uuid, nullif($4,'')::uuid,
			  $5, $6, $7, $8, 'meowcaller',
			  nullif($9,''), $10,
			  coalesce($11::timestamptz, case when $8 = 'active' then $10::timestamptz end),
			  case when $8 in ('rejected','ended','failed') then $10::timestamptz else null end,
			  $10
			)
			on conflict (session_id, provider_call_id) do nothing
			returning id::text
		`, session.OrganizationID, session.ID, conversationID, leadID,
			event.CallID, event.PeerJID, event.Direction, event.State, event.Reason,
			event.OccurredAt, event.PeerAnsweredAt).Scan(&callID)
		if errors.Is(err, pgx.ErrNoRows) {
			// A concurrent provider callback won the identity race.
			return true, errors.New("Evolution call state identity race; retry durable event")
		}
		if err != nil {
			return true, err
		}
	} else if err != nil {
		return true, err
	} else {
		if previousDirection != event.Direction {
			return true, errors.New("Evolution call state identity changed")
		}
		if previousPeer != event.PeerJID {
			var sameContact bool
			err = tx.QueryRow(ctx, `
				select exists (
				  select 1 from public.whatsapp_contact_identity_aliases alias
				  where alias.organization_id = $1::uuid and alias.session_id = $2::uuid
				    and ((alias.alias_jid = $3 and alias.canonical_jid = $4)
				      or (alias.alias_jid = $4 and alias.canonical_jid = $3))
				)
			`, session.OrganizationID, session.ID, previousPeer, event.PeerJID).Scan(&sameContact)
			if err != nil || !sameContact {
				return true, errors.New("Evolution call state contact identity changed")
			}
		}
		nextState := nextCallState(previousState, event.State, previousAt, event.OccurredAt)
		_, err = tx.Exec(ctx, `
			update public.whatsapp_calls
			set state = $2,
			    reason = case when $2 = $4 then coalesce(nullif($3,''), reason) else reason end,
			    answer_claim_token = case when $4 in ('active','rejected','ended','failed')
			      then null else answer_claim_token end,
			    answered_at = case
			      when $6::timestamptz is not null then least(answered_at, $6::timestamptz)
			      when $4 = 'active' then coalesce(answered_at, $5::timestamptz)
			      else answered_at end,
			    ended_at = case when $4 in ('rejected','ended','failed') then coalesce(ended_at, $5::timestamptz) else ended_at end,
			    last_event_at = greatest(last_event_at, $5::timestamptz)
			where id = $1::uuid
		`, callID, nextState, event.Reason, event.State, event.OccurredAt, event.PeerAnsweredAt)
		if err != nil {
			return true, err
		}
	}
	if err := updateWhatsAppCallTimeline(ctx, tx, callID); err != nil {
		return true, err
	}
	return true, nil
}

func findCallConversationAtIngress(
	ctx context.Context,
	tx pgx.Tx,
	session evolutionWebhookSession,
	peerJID string,
) (string, string, error) {
	rows, err := tx.Query(ctx, `
		select c.id::text, coalesce(c.lead_id::text, '')
		from public.whatsapp_conversations c
		where c.organization_id = $1::uuid
		  and c.session_id = $2::uuid
		  and c.deleted_at is null
		  and coalesce(c.is_group, false) = false
		  and (
		    c.remote_jid = $3
		    or exists (
		      select 1 from public.whatsapp_contact_identity_aliases alias
		      where alias.organization_id = c.organization_id
		        and alias.session_id = c.session_id
		        and alias.alias_jid = $3
		        and alias.canonical_jid = c.remote_jid
		    )
		  )
		order by c.id
		limit 2
	`, session.OrganizationID, session.ID, peerJID)
	if err != nil {
		return "", "", err
	}
	defer rows.Close()
	var conversationID, leadID string
	count := 0
	for rows.Next() {
		count++
		if err := rows.Scan(&conversationID, &leadID); err != nil {
			return "", "", err
		}
	}
	if err := rows.Err(); err != nil {
		return "", "", err
	}
	if count != 1 {
		return "", "", nil
	}
	return conversationID, leadID, nil
}

func updateWhatsAppCallTimeline(ctx context.Context, tx pgx.Tx, callID string) error {
	var organizationID, leadID, direction, state, recordingStatus, operatorID string
	var eventAt time.Time
	err := tx.QueryRow(ctx, `
		select organization_id::text, coalesce(lead_id::text,''), direction,
		       state, recording_status, coalesce(operator_user_id::text,''),
		       coalesce(offered_at, created_at)
		from public.whatsapp_calls where id = $1::uuid
	`, callID).Scan(&organizationID, &leadID, &direction, &state, &recordingStatus, &operatorID, &eventAt)
	if err != nil || leadID == "" {
		return err
	}
	title := "Ligação de WhatsApp realizada"
	if direction == "incoming" {
		title = "Ligação de WhatsApp recebida"
	}
	metadata := fmt.Sprintf(
		`{"whatsapp_call_id":%q,"direction":%q,"state":%q,"recording_status":%q}`,
		callID, direction, state, recordingStatus,
	)
	_, err = tx.Exec(ctx, `
		insert into public.lead_timeline_events (
		  id, organization_id, lead_id, user_id, actor_user_id,
		  event_type, title, description, metadata, event_at
		)
		values (
		  $8::uuid, $1::uuid, $2::uuid, nullif($3,'')::uuid, nullif($3,'')::uuid,
		  'whatsapp_call', $4, $5, $6::jsonb, $7
		)
		on conflict (id) do update
		set description = excluded.description,
		    metadata = excluded.metadata,
		    actor_user_id = coalesce(excluded.actor_user_id, lead_timeline_events.actor_user_id),
		    user_id = coalesce(excluded.user_id, lead_timeline_events.user_id)
		where lead_timeline_events.event_type = 'whatsapp_call'
		  and lead_timeline_events.organization_id = excluded.organization_id
		  and lead_timeline_events.lead_id = excluded.lead_id
	`, organizationID, leadID, operatorID, title,
		callStateDescription(direction, state), metadata, eventAt, callID)
	return err
}

func encodeCallRecordingManifest(channels []map[string]any) string {
	if len(channels) == 0 {
		return "[]"
	}
	parts := make([]string, 0, len(channels))
	for _, channel := range channels {
		parts = append(parts, fmt.Sprintf(
			`{"channel":%q,"contentType":"audio/wav","sizeBytes":%d}`,
			channel["channel"], channel["sizeBytes"],
		))
	}
	return "[" + strings.Join(parts, ",") + "]"
}

// The call projector uses the authenticated provider session and bypasses the
// message lane. A recording arriving early is returned as retryable so the
// provider can redeliver it after its matching state event has committed.
func (repo Repository) acceptPilotCallWebhook(ctx context.Context, session evolutionWebhookSession, envelope evolutionWebhookEnvelope) (evolutionWebhookReceipt, error) {
	receipt := evolutionWebhookReceipt{ID: envelope.EventKey, SessionID: session.ID, EventType: envelope.EventType, Status: "processed", Inline: true}
	if !repo.functions.callPilotContains(session.ID) {
		return receipt, nil
	}
	tx, err := repo.db.Pool().Begin(ctx)
	if err != nil {
		return evolutionWebhookReceipt{}, err
	}
	defer tx.Rollback(ctx)
	if _, err := repo.applyEvolutionCallWebhook(ctx, tx, session, envelope.EventType, envelope.Payload); err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("call_projection", err)
	}
	if err := tx.Commit(ctx); err != nil {
		return evolutionWebhookReceipt{}, err
	}
	return receipt, nil
}
