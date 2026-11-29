package whatsapp

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"net/url"
	"strings"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

var (
	errWebhookUnauthorized      = errors.New("whatsapp webhook unauthorized")
	errWebhookSessionMismatch   = errors.New("whatsapp webhook session mismatch")
	errWebhookSchemaUnavailable = errors.New("whatsapp webhook schema unavailable")
)

const evolutionWebhookSchemaCompatibilityQuery = `
	select
		to_regclass('public.whatsapp_webhook_inbox') is not null
		and exists (
			select 1
			from pg_catalog.pg_attribute
			where attrelid = to_regclass('public.whatsapp_webhook_inbox')
			  and attname = 'processing_lane'
			  and attnum > 0
			  and not attisdropped
		)
		and exists (
			select 1
			from pg_catalog.pg_attribute
			where attrelid = to_regclass('public.whatsapp_webhook_inbox')
			  and attname = 'provider_occurred_at'
			  and attnum > 0
			  and not attisdropped
		)
		and exists (
			select 1
			from pg_catalog.pg_attribute
			where attrelid = to_regclass('public.whatsapp_webhook_inbox')
			  and attname = 'processing_epoch'
			  and attnum > 0
			  and not attisdropped
		)
		and exists (
			select 1
			from pg_catalog.pg_attribute
			where attrelid = to_regclass('public.whatsapp_webhook_inbox')
			  and attname = 'edge_execution_id'
			  and attnum > 0
			  and not attisdropped
		)
		and to_regprocedure(
			'public.reserve_whatsapp_webhook_edge_execution(uuid,uuid,uuid,text)'
		) is not null
		and to_regprocedure(
			'public.cancel_whatsapp_webhook_edge_execution(uuid,uuid,uuid,uuid)'
		) is not null
		and exists (
			select 1
			from pg_catalog.pg_attribute
			where attrelid = to_regclass('public.whatsapp_webhook_routing_snapshots')
			  and attname = 'processing_epoch'
			  and attnum > 0
			  and not attisdropped
		)
		and exists (
			select 1
			from pg_catalog.pg_trigger
			where tgrelid = to_regclass('public.whatsapp_webhook_inbox')
			  and tgname = 'guard_whatsapp_webhook_inbox_epoch_before_write'
			  and tgenabled in ('O', 'A')
		)
		and exists (
			select 1
			from pg_catalog.pg_trigger
			where tgrelid = to_regclass('public.whatsapp_webhook_routing_snapshots')
			  and tgname = 'guard_whatsapp_webhook_routing_snapshot_epoch_before_insert'
			  and tgenabled in ('O', 'A')
		)
		and to_regclass('private.whatsapp_webhook_session_cutovers') is not null
		and to_regclass('private.whatsapp_webhook_ignored_events') is not null
		and to_regprocedure(
			'private.whatsapp_conversation_contact_pn_evidence(uuid,uuid,uuid)'
		) is not null
		and to_regprocedure(
			'public.record_whatsapp_webhook_contact_pn_quarantine(uuid,uuid,uuid,uuid,text)'
		) is not null
		and to_regprocedure(
			'private.activate_whatsapp_webhook_session_cutover(uuid,uuid)'
		) is not null
		and to_regprocedure(
			'private.capture_whatsapp_webhook_routing_snapshot_v2(uuid,uuid,text,text,text,text,boolean,text[],text,text,text,boolean,boolean,boolean,uuid,uuid,uuid,integer)'
		) is not null
		and to_regclass('public.whatsapp_webhook_routing_outcomes') is not null
		and to_regprocedure(
			'public.resolve_whatsapp_webhook_inherited_routing_target(uuid,uuid,text)'
		) is not null
		and to_regprocedure(
			'private.cleanup_whatsapp_webhook_routing_provenance(integer,timestamp with time zone)'
		) is not null
		and coalesce((
			select indisready and indisvalid
			from pg_catalog.pg_index
			where indexrelid = to_regclass('public.whatsapp_webhook_inbox_lane_session_due_head_idx')
		), false)
		and coalesce((
			select indisready and indisvalid
			from pg_catalog.pg_index
			where indexrelid = to_regclass('public.whatsapp_webhook_inbox_session_processing_idx')
		), false)
`

const releaseWhatsAppOutboxRetriesAfterReconnectQuery = `
	update public.whatsapp_outbox
	set next_attempt_at = now(),
	    updated_at = now()
	where organization_id = $1::uuid
	  and session_id = $2::uuid
	  and status = 'retry'
	  and attempts < max_attempts
	  and next_attempt_at > now()
`

type evolutionWebhookSchemaGate struct {
	mu        sync.Mutex
	checkedAt time.Time
	err       error
}

func (repo Repository) ensureEvolutionWebhookSchema(ctx context.Context) error {
	gate := repo.webhookSchemaGate
	if gate == nil {
		gate = &evolutionWebhookSchemaGate{}
	}

	gate.mu.Lock()
	defer gate.mu.Unlock()
	now := time.Now()
	cacheTTL := 5 * time.Minute
	if gate.err != nil {
		cacheTTL = 5 * time.Second
	}
	if !gate.checkedAt.IsZero() && now.Sub(gate.checkedAt) < cacheTTL {
		return gate.err
	}

	checkContext, cancel := context.WithTimeout(ctx, 2*time.Second)
	defer cancel()
	compatible := false
	err := repo.db.Pool().QueryRow(checkContext, evolutionWebhookSchemaCompatibilityQuery).Scan(&compatible)
	if err == nil && !compatible {
		err = fmt.Errorf("%w: required A1 inbox columns, routing functions, or fair-claim indexes are missing", errWebhookSchemaUnavailable)
	} else if err != nil {
		err = fmt.Errorf("%w: %v", errWebhookSchemaUnavailable, err)
	}
	gate.checkedAt = now
	gate.err = err
	return err
}

var errLegacyNativeCaptureSnapshot = errors.New("legacy WhatsApp native mode requires a legacy capture snapshot")

type evolutionWebhookEnvelope struct {
	SessionID           string
	RouteInstanceID     string
	InstanceID          string
	InstanceName        string
	EventType           string
	InstanceToken       string
	WebhookHeaderTokens []string
	EventKey            string
	rawBodyEventKey     string
	Payload             []byte
	ReceivedAt          time.Time
}

type evolutionWebhookReceipt struct {
	ID        string `json:"id"`
	SessionID string `json:"sessionId"`
	EventType string `json:"eventType"`
	Status    string `json:"status"`
	Duplicate bool   `json:"duplicate"`
	Inline    bool   `json:"inline,omitempty"`
}

type evolutionWebhookIngressStageError struct {
	stage string
	err   error
}

func (e *evolutionWebhookIngressStageError) Error() string { return e.err.Error() }
func (e *evolutionWebhookIngressStageError) Unwrap() error { return e.err }

func webhookIngressStage(stage string, err error) error {
	if err == nil {
		return nil
	}
	return &evolutionWebhookIngressStageError{stage: stage, err: err}
}

type evolutionWebhookSession struct {
	ID             string
	OrganizationID string
	InstanceID     string
	InstanceName   string
	InstanceToken  string
	WebhookToken   string
	Status         string
	Active         bool
}

func evolutionWebhookSessionInactive(session evolutionWebhookSession) bool {
	status := strings.ToLower(strings.TrimSpace(session.Status))
	return !session.Active || status == "deleted" || status == "disabled"
}

func (repo Repository) AuthorizeEvolutionWebhookRoute(ctx context.Context, query url.Values, headers http.Header) error {
	if hasEvolutionWebhookQueryCredential(query) {
		return errWebhookUnauthorized
	}
	sessionID := strings.TrimSpace(query.Get("session_id"))
	if _, ok := normalizeUUID(sessionID); !ok {
		return errWebhookUnauthorized
	}
	session, err := repo.evolutionWebhookSession(ctx, sessionID)
	if err != nil {
		return errWebhookUnauthorized
	}
	return authorizeEvolutionWebhookRouteSession(session, evolutionWebhookEnvelope{
		RouteInstanceID:     strings.TrimSpace(query.Get("instance_id")),
		WebhookHeaderTokens: suppliedEvolutionWebhookHeaderTokens(headers),
	})
}

func parseEvolutionWebhookEnvelope(query url.Values, headers http.Header, body []byte) (evolutionWebhookEnvelope, error) {
	if hasEvolutionWebhookQueryCredential(query) {
		return evolutionWebhookEnvelope{}, fmt.Errorf("%w: webhook credentials are not allowed in the URL", ErrInvalidInput)
	}
	payload := map[string]any{}
	if len(body) == 0 || json.Unmarshal(body, &payload) != nil {
		return evolutionWebhookEnvelope{}, fmt.Errorf("%w: webhook payload must be a JSON object", ErrInvalidInput)
	}
	data := mapFromAny(payload["data"])

	envelope := evolutionWebhookEnvelope{
		SessionID: strings.TrimSpace(stringFromAny(firstPresentAny(
			query.Get("session_id"),
			payload["session_id"],
			payload["sessionId"],
			data["session_id"],
			data["sessionId"],
		))),
		RouteInstanceID: strings.TrimSpace(query.Get("instance_id")),
		InstanceID: strings.TrimSpace(stringFromAny(firstPresentAny(
			payload["instance_id"],
			payload["instanceId"],
			payload["instanceID"],
			data["instance_id"],
			data["instanceId"],
			data["instanceID"],
		))),
		InstanceName: strings.TrimSpace(stringFromAny(firstPresentAny(
			query.Get("instance_name"),
			payload["instance_name"],
			payload["instanceName"],
			payload["instance"],
			data["instance_name"],
			data["instanceName"],
			data["instance"],
		))),
		EventType: strings.ToLower(strings.TrimSpace(stringFromAny(firstPresentAny(
			payload["event"],
			payload["type"],
			payload["action"],
			payload["Event"],
			data["event"],
		)))),
		InstanceToken: strings.TrimSpace(stringFromAny(firstPresentAny(
			payload["instanceToken"],
			payload["instance_token"],
			payload["InstanceToken"],
			data["instanceToken"],
			data["instance_token"],
			data["InstanceToken"],
		))),
		WebhookHeaderTokens: suppliedEvolutionWebhookHeaderTokens(headers),
		Payload:             append([]byte(nil), body...),
		ReceivedAt:          time.Now().UTC(),
	}

	if envelope.SessionID == "" {
		return evolutionWebhookEnvelope{}, fmt.Errorf("%w: session_id is required", ErrInvalidInput)
	}
	if _, ok := normalizeUUID(envelope.SessionID); !ok {
		return evolutionWebhookEnvelope{}, fmt.Errorf("%w: session_id is invalid", ErrInvalidInput)
	}
	if envelope.EventType == "" {
		envelope.EventType = "unknown"
	}
	// Preserve the provider payload hash used by the existing deduplication
	// contract while keeping the persisted payload free of credentials.
	envelope.EventKey = evolutionWebhookEventKey(envelope.SessionID, body)
	envelope.rawBodyEventKey = envelope.EventKey
	sanitizedPayload, err := sanitizeEvolutionWebhookPayload(payload)
	if err != nil {
		return evolutionWebhookEnvelope{}, fmt.Errorf("%w: webhook payload could not be sanitized", ErrInvalidInput)
	}
	envelope.Payload = sanitizedPayload
	return envelope, nil
}

type evolutionWebhookQueryRower interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

// lookupEvolutionWebhookRetainedTombstoneReplay is shared by the early replay
// path and the inbox conflict path. The caller must first prove that eventKey
// hashes this session's exact callback bytes. A provider message ID alone is
// never sufficient to acknowledge a redacted delivery.
func lookupEvolutionWebhookRetainedTombstoneReplay(
	ctx context.Context,
	querier evolutionWebhookQueryRower,
	session evolutionWebhookSession,
	eventKey string,
	eventType string,
) (evolutionWebhookReceipt, bool, error) {
	var receipt evolutionWebhookReceipt
	err := querier.QueryRow(ctx, `
		select inbox.id::text, inbox.session_id::text, inbox.event_type, inbox.status
		from public.whatsapp_webhook_inbox as inbox
		where inbox.organization_id = $1::uuid
		  and inbox.session_id = $2::uuid
		  and inbox.event_key = $3
		  and inbox.provider = 'evolution_go'
		  and inbox.event_type = $4
		  and inbox.status in ('processed', 'dead')
		  and (
		    inbox.payload = '{"__vimob_retention":"expired_unlinked_v1"}'::jsonb
		    or (
		      inbox.payload #>> '{__vimob_retention,kind}' = 'partial_expired_unlinked_v1'
		      and inbox.payload #>> '{__vimob_retention,redacted_count}' ~ '^[1-9][0-9]{0,5}$'
		      and pg_catalog.jsonb_typeof(inbox.payload #> '{data,messages}') = 'array'
		      and pg_catalog.jsonb_typeof(
		        inbox.payload #> '{__vimob_ingress,routing_snapshot,messages}'
		      ) = 'array'
		    )
		  )
		  and exists (
		    select 1 from public.whatsapp_webhook_routing_snapshots as snapshot
		    where snapshot.organization_id = inbox.organization_id
		      and snapshot.session_id = inbox.session_id
		      and snapshot.inbox_event_key = inbox.event_key
		      and snapshot.snapshot->>'unlinked_capture_policy' = 'v1'
		      and snapshot.snapshot->>'state' = 'unlinked'
		  )
		limit 1
	`, session.OrganizationID, session.ID, eventKey, eventType).Scan(
		&receipt.ID, &receipt.SessionID, &receipt.EventType, &receipt.Status,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return evolutionWebhookReceipt{}, false, nil
	}
	if err != nil {
		return evolutionWebhookReceipt{}, false, err
	}
	receipt.Duplicate = true
	return receipt, true, nil
}

func (repo Repository) AcceptEvolutionWebhook(ctx context.Context, envelope evolutionWebhookEnvelope) (evolutionWebhookReceipt, error) {
	session, err := repo.evolutionWebhookSession(ctx, envelope.SessionID)
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("session_lookup", err)
	}
	if evolutionWebhookSessionInactive(session) {
		return evolutionWebhookReceipt{}, ErrSessionNotFound
	}
	if err := authorizeEvolutionWebhookEnvelopeSession(session, envelope); err != nil {
		return evolutionWebhookReceipt{}, err
	}

	eventKey := strings.TrimSpace(envelope.EventKey)
	if eventKey == "" {
		eventKey = evolutionWebhookEventKey(session.ID, envelope.Payload)
	}
	// Keep the proof over the original signed callback bytes. Group filtering
	// may later narrow the durable payload while retaining this original key.
	terminalTombstoneKeyMatches := eventKey == evolutionWebhookEventKey(session.ID, envelope.Payload)
	// Payload credentials are removed before AcceptEvolutionWebhook sees the
	// body. Preserve the parser's hash of the exact original callback so a
	// retained tombstone can still recognize an authenticated replay.
	if envelope.rawBodyEventKey != "" && eventKey == envelope.rawBodyEventKey {
		terminalTombstoneKeyMatches = true
	}
	envelope.EventKey = eventKey
	if evolutionCallEventKind(envelope.EventType) != "" {
		receipt, err := repo.acceptPilotCallWebhook(ctx, session, envelope)
		if !errors.Is(err, errCallStateNotYetReceived) {
			return receipt, err
		}
	}
	if evolutionWebhookIsHistorySyncControl(pendingEvolutionWebhook{
		EventType: envelope.EventType,
		Payload:   envelope.Payload,
	}) {
		return evolutionWebhookReceipt{
			ID:        eventKey,
			SessionID: session.ID,
			EventType: envelope.EventType,
			Status:    "processed",
			Inline:    true,
		}, nil
	}
	// Regra de produto (11/11/2026): recibo de Status (stories) nao entra na
	// inbox duravel. E reconhecido apos validar sessao e credenciais, no mesmo
	// molde do trafego de grupos abaixo.
	if evolutionWebhookIsStatusBroadcastReceiptOnly(pendingEvolutionWebhook{
		EventType: envelope.EventType,
		Payload:   envelope.Payload,
	}) {
		return evolutionWebhookReceipt{
			ID:        eventKey,
			SessionID: session.ID,
			EventType: envelope.EventType,
			Status:    "processed",
			Inline:    true,
		}, nil
	}
	filteredItem, groupOnly, err := prepareEvolutionWebhookWithoutGroupMessages(pendingEvolutionWebhook{
		EventType: envelope.EventType,
		Payload:   envelope.Payload,
	})
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("group_filter", err)
	}
	if groupOnly {
		// Group traffic is outside the CRM lead channel. Acknowledge it only
		// after the session and webhook credentials were validated, but before
		// inserting anything in the durable inbox.
		return evolutionWebhookReceipt{
			ID:        eventKey,
			SessionID: session.ID,
			EventType: envelope.EventType,
			Status:    "processed",
			Inline:    true,
		}, nil
	}
	// A provider normally emits one message per callback. If a version sends a
	// mixed batch, persist only its direct members so a lead is not discarded
	// together with group traffic.
	envelope.Payload = filteredItem.Payload
	if reason := nativeEvolutionTechnicalIgnoreReason(pendingEvolutionWebhook{
		EventType: envelope.EventType,
		Payload:   envelope.Payload,
	}); reason != "" {
		if err := repo.ensureEvolutionWebhookSchema(ctx); err != nil {
			return evolutionWebhookReceipt{}, err
		}
		var inserted bool
		err := repo.db.Pool().QueryRow(ctx, `
			with recorded as (
			  insert into private.whatsapp_webhook_ignored_events (
			    organization_id, session_id, event_key, reason
			  ) values ($1::uuid, $2::uuid, $3, $4)
			  on conflict (organization_id, session_id, event_key) do nothing
			  returning 1
			)
			select exists (select 1 from recorded)
		`, session.OrganizationID, session.ID, eventKey, reason).Scan(&inserted)
		if err != nil {
			return evolutionWebhookReceipt{}, webhookIngressStage("record_ignored", fmt.Errorf("record ignored Evolution webhook: %w", err))
		}
		return evolutionWebhookReceipt{
			ID:        eventKey,
			SessionID: session.ID,
			EventType: envelope.EventType,
			Status:    "processed",
			Duplicate: !inserted,
			Inline:    true,
		}, nil
	}
	inlineState, err := evolutionWebhookInlineSessionState(envelope)
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("inline_state_parse", err)
	}
	if inlineState.Handled {
		if err := repo.ensureEvolutionWebhookSchema(ctx); err != nil {
			return evolutionWebhookReceipt{}, err
		}
		// An old callback may be redelivered after the session cutover. If its
		// original event key already exists in the inbox, acknowledge the replay
		// without applying a stale connection state to the live session. This
		// also closes the race where cutover activates just after the lookup.
		var retainedID, retainedStatus string
		err := repo.db.Pool().QueryRow(ctx, `
			select inbox.id::text, inbox.status
			from public.whatsapp_webhook_inbox inbox
			where inbox.organization_id = $1::uuid
			  and inbox.session_id = $2::uuid
			  and inbox.event_key = $3
			limit 1
		`, session.OrganizationID, session.ID, eventKey).Scan(&retainedID, &retainedStatus)
		if err == nil {
			return evolutionWebhookReceipt{
				ID:        retainedID,
				SessionID: session.ID,
				EventType: envelope.EventType,
				Status:    retainedStatus,
				Duplicate: true,
				Inline:    true,
			}, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return evolutionWebhookReceipt{}, webhookIngressStage("inline_replay_lookup", fmt.Errorf("check retained Evolution webhook state replay: %w", err))
		}
		if err := repo.applyEvolutionWebhookSessionState(ctx, session, inlineState); err != nil {
			return evolutionWebhookReceipt{}, webhookIngressStage("apply_session_state", err)
		}
		return evolutionWebhookReceipt{
			ID:        eventKey,
			SessionID: session.ID,
			EventType: envelope.EventType,
			Status:    "processed",
			Inline:    true,
		}, nil
	}
	if err := repo.ensureEvolutionWebhookSchema(ctx); err != nil {
		return evolutionWebhookReceipt{}, err
	}
	parts, err := prepareEvolutionWebhookDurableParts(envelope)
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("prepare_durable", err)
	}
	if len(parts) == 0 {
		return evolutionWebhookReceipt{}, webhookIngressStage("prepare_durable", fmt.Errorf("prepare Evolution webhook durable delivery: no payload parts"))
	}
	firstEventType := parts[0].EventType
	// Retention removes the original message content but keeps a terminal inbox
	// tombstone and immutable routing snapshot. Recognize an authenticated exact
	// callback replay before the legacy managed-intake lookup compares that
	// redacted content with the callback and reports a false provider collision.
	if terminalTombstoneKeyMatches {
		retained, found, err := lookupEvolutionWebhookRetainedTombstoneReplay(
			ctx, repo.db.Pool(), session, eventKey, firstEventType,
		)
		if err != nil {
			return evolutionWebhookReceipt{}, webhookIngressStage("retained_replay_lookup", err)
		}
		if found {
			return retained, nil
		}
	}

	tx, err := repo.db.Pool().Begin(ctx)
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("begin_transaction", err)
	}
	defer func() { _ = tx.Rollback(ctx) }()

	processingEpoch, err := currentEvolutionWebhookProcessingEpoch(ctx, tx, session)
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("processing_epoch", err)
	}
	automationIngress, err := loadAutomationReplyIngress(ctx, tx, session, envelope)
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("automation_reply_scope", err)
	}
	parts, err = attachEvolutionWebhookRoutingSnapshots(ctx, tx, session, parts, processingEpoch, repo.postFormGuardEnabled, repo.legacyNativeCompatEnabled, repo.liveBoundDeadBacklogBypassEnabled)
	if err != nil {
		// The terminal retention scrub can commit between the read-only early
		// replay probe and this transaction. A managed lookup then sees redacted
		// message content and reports a provider collision. Release the failed
		// transaction before rechecking the exact tombstone in a fresh snapshot.
		var collision *pgconn.PgError
		if terminalTombstoneKeyMatches && errors.As(err, &collision) &&
			collision.Code == "23505" && collision.Message == "managed_whatsapp_provider_message_collision" {
			if rollbackErr := tx.Rollback(ctx); rollbackErr != nil {
				return evolutionWebhookReceipt{}, webhookIngressStage("routing_snapshot_rollback", errors.Join(err, rollbackErr))
			}
			retained, found, lookupErr := lookupEvolutionWebhookRetainedTombstoneReplay(
				ctx, repo.db.Pool(), session, eventKey, firstEventType,
			)
			if lookupErr != nil {
				return evolutionWebhookReceipt{}, webhookIngressStage("retained_replay_lookup", lookupErr)
			}
			if found {
				return retained, nil
			}
		}
		return evolutionWebhookReceipt{}, webhookIngressStage("routing_snapshot", fmt.Errorf("capture Evolution webhook routing provenance: %w", err))
	}

	automationCandidates, err := prepareAutomationReplyAdmissions(ctx, tx, session, parts, automationIngress)
	if err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("automation_reply_prepare", err)
	}
	// Insert the original event key first. Besides preserving the public receipt
	// contract, this is a rolling-deploy fence: if an older API replica already
	// persisted the unsplit callback, this replica must not add derived rows that
	// would process the same provider messages twice.
	first := parts[0]
	var receipt evolutionWebhookReceipt
	var firstCreatedAt time.Time
	err = tx.QueryRow(ctx, `
		insert into public.whatsapp_webhook_inbox (
			organization_id,
			session_id,
			provider,
			provider_instance_id,
			event_key,
			event_type,
			payload,
			processing_lane,
			provider_occurred_at,
			status,
			next_attempt_at,
			created_at,
			expires_at,
			processing_epoch
		)
		values (
			$1::uuid,
			$2::uuid,
			'evolution_go',
			nullif($3, ''),
			$4,
			$5,
			$6::jsonb,
			$7,
			$8,
			'pending',
			now(),
			clock_timestamp(),
			now() + interval '30 days',
			$9::integer
		)
		on conflict (event_key) do nothing
		returning id::text, session_id::text, event_type, status, created_at
	`, session.OrganizationID, session.ID, firstNonEmpty(session.InstanceID, session.InstanceName), first.EventKey, first.EventType, string(first.Payload), first.ProcessingLane, first.ProviderOccurredAt, first.ProcessingEpoch).Scan(
		&receipt.ID,
		&receipt.SessionID,
		&receipt.EventType,
		&receipt.Status,
		&firstCreatedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		receipt.Duplicate = true
		var exactRoutingReplay bool
		// Once retention has replaced a completed inbox body with a minimal
		// tombstone, the raw callback's session-scoped SHA-256 event key is the
		// remaining exact-replay proof. Derived batch parts retain this first key.
		err = tx.QueryRow(ctx, `
			select
			  id::text,
			  session_id::text,
			  event_type,
			  status,
			  created_at,
			  provider = 'evolution_go'
			    and event_type = $4
			    and coalesce(
			      (payload #> '{__vimob_ingress}') - 'epoch_capable' =
			        ($5::jsonb #> '{__vimob_ingress}') - 'epoch_capable',
			      false
			    ) as exact_routing_replay
			from public.whatsapp_webhook_inbox
			where organization_id = $1::uuid
			  and session_id = $2::uuid
			  and event_key = $3
			limit 1
		`, session.OrganizationID, session.ID, eventKey, first.EventType, string(first.Payload)).Scan(
			&receipt.ID,
			&receipt.SessionID,
			&receipt.EventType,
			&receipt.Status,
			&firstCreatedAt,
			&exactRoutingReplay,
		)
		if err == nil && !exactRoutingReplay {
			if terminalTombstoneKeyMatches {
				_, exactRoutingReplay, err = lookupEvolutionWebhookRetainedTombstoneReplay(
					ctx, tx, session, eventKey, first.EventType,
				)
			}
			if err == nil && !exactRoutingReplay {
				return evolutionWebhookReceipt{}, webhookIngressStage("replay_conflict", errors.New("persist Evolution webhook: event key routing provenance conflict"))
			}
		}
	}
	if err != nil {
		stage := "insert_inbox"
		if receipt.Duplicate {
			stage = "replay_lookup"
		}
		return evolutionWebhookReceipt{}, webhookIngressStage(stage, err)
	}
	if receipt.Duplicate {
		// Snapshot capture precedes the inbox INSERT so both can commit atomically.
		// An event-key conflict means this callback owns no new inbox row; rollback
		// every tentative ledger row instead of committing orphan provenance.
		if err := tx.Rollback(ctx); err != nil {
			return evolutionWebhookReceipt{}, webhookIngressStage("replay_rollback", err)
		}
		return receipt, nil
	}

	if len(parts) > 1 {
		encodedParts, err := json.Marshal(parts[1:])
		if err != nil {
			return evolutionWebhookReceipt{}, webhookIngressStage("batch_encode", fmt.Errorf("encode Evolution webhook batch parts: %w", err))
		}
		var insertedParts int
		if err := tx.QueryRow(ctx, `
			with inserted as (
			  insert into public.whatsapp_webhook_inbox (
				organization_id,
				session_id,
				provider,
				provider_instance_id,
				event_key,
				event_type,
				payload,
				processing_lane,
				provider_occurred_at,
				status,
				next_attempt_at,
				created_at,
				expires_at,
				processing_epoch
			)
			  select
				$1::uuid,
				$2::uuid,
				'evolution_go',
				nullif($3, ''),
				part.event_key,
				part.event_type,
				part.payload,
				part.processing_lane,
				part.provider_occurred_at,
				'pending',
				now(),
				$5::timestamptz + (part.ordinal::double precision * interval '1 microsecond'),
				now() + interval '30 days',
				part.processing_epoch
			  from jsonb_to_recordset($4::jsonb) as part (
				event_key text,
				event_type text,
				payload jsonb,
				processing_lane text,
				processing_epoch integer,
				provider_occurred_at timestamptz,
				ordinal integer
			)
			  order by part.ordinal
			  on conflict (event_key) do nothing
			  returning 1
			)
			select count(*)::integer from inserted
		`, session.OrganizationID, session.ID, firstNonEmpty(session.InstanceID, session.InstanceName), string(encodedParts), firstCreatedAt).Scan(&insertedParts); err != nil {
			return evolutionWebhookReceipt{}, webhookIngressStage("insert_batch", fmt.Errorf("persist Evolution webhook batch parts: %w", err))
		}
		if insertedParts != len(parts)-1 {
			// Every routing snapshot was captured in this transaction. A conflict on
			// any derived key therefore invalidates the whole callback; committing a
			// partial set would strand ledger rows or attach them to another receipt.
			return evolutionWebhookReceipt{}, webhookIngressStage("batch_conflict", errors.New("persist Evolution webhook batch parts: derived event key conflict"))
		}
	}
	for _, candidate := range automationCandidates {
		if err := candidate.record(ctx, tx, session, automationIngress.Generation); err != nil {
			return evolutionWebhookReceipt{}, webhookIngressStage("automation_reply_admission", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return evolutionWebhookReceipt{}, webhookIngressStage("commit_transaction", err)
	}
	return receipt, nil
}

// The session lock serializes ingress with an explicit cutover. Read the epoch
// in a separate statement after taking the lock so a concurrent activation
// cannot leave this transaction with a stale cutover-table snapshot.
func currentEvolutionWebhookProcessingEpoch(
	ctx context.Context,
	tx pgx.Tx,
	session evolutionWebhookSession,
) (int, error) {
	var locked bool
	err := tx.QueryRow(ctx, `
		select true
		from public.whatsapp_sessions
		where organization_id = $1::uuid
		  and id = $2::uuid
		  and provider = 'evolution_go'
		  and coalesce(is_active, true) = true
		  and lower(btrim(coalesce(status, ''))) not in ('deleted', 'disabled')
		for key share
	`, session.OrganizationID, session.ID).Scan(&locked)
	if err != nil {
		return 0, fmt.Errorf("lock Evolution webhook session for ingress: %w", err)
	}
	var epoch int
	err = tx.QueryRow(ctx, `
		select coalesce((
		  select active_epoch
		  from private.whatsapp_webhook_session_cutovers
		  where session_id = $1::uuid
		), 0)
	`, session.ID).Scan(&epoch)
	if err != nil {
		return 0, fmt.Errorf("read Evolution webhook processing epoch: %w", err)
	}
	if epoch != 0 && epoch != 1 {
		return 0, fmt.Errorf("unsupported Evolution webhook processing epoch %d", epoch)
	}
	return epoch, nil
}

const (
	evolutionWebhookLiveWindow       = 10 * time.Minute
	evolutionWebhookMaxSplitMessages = 128
	evolutionWebhookMaxRoutingBytes  = 256
	evolutionWebhookRoutingMetaKey   = "__vimob_ingress"
	evolutionWebhookSessionRoute     = "__session__"
)

type evolutionWebhookDurablePart struct {
	EventKey           string          `json:"event_key"`
	EventType          string          `json:"event_type"`
	Payload            json.RawMessage `json:"payload"`
	ProcessingLane     string          `json:"processing_lane"`
	ProcessingEpoch    int             `json:"processing_epoch"`
	ProviderOccurredAt *time.Time      `json:"provider_occurred_at"`
	ReceivedAt         time.Time       `json:"-"`
	Ordinal            int             `json:"ordinal"`
}

type evolutionWebhookRoutingSnapshotEnvelope struct {
	Version  int              `json:"version"`
	Messages []map[string]any `json:"messages"`
}

type evolutionWebhookMessageListLocation struct {
	topLevelKey string
	nestedKey   string
	values      []any
}

// prepareEvolutionWebhookDurableParts isolates a provider batch without doing
// provider I/O. Every part remains in the same database transaction, the first
// part keeps the original event key, and later parts receive deterministic
// derived keys. This preserves fast ACK and callback-level deduplication while
// letting a current text use the live lane independently from history/media.
func prepareEvolutionWebhookDurableParts(envelope evolutionWebhookEnvelope) ([]evolutionWebhookDurablePart, error) {
	payloadParts, receiptEffects, err := splitEvolutionWebhookReceiptEffects(envelope)
	if err != nil {
		return nil, err
	}
	if !receiptEffects {
		var split bool
		payloadParts, split, err = splitEvolutionWebhookMessageBatch(envelope.Payload)
		if err != nil {
			return nil, err
		}
		if !split {
			payloadParts = [][]byte{envelope.Payload}
		}
	}

	parts := make([]evolutionWebhookDurablePart, 0, len(payloadParts))
	for index, payloadPart := range payloadParts {
		annotatedPayload := payloadPart
		if !receiptEffects {
			annotatedPayload, err = annotateEvolutionWebhookRouting(payloadPart)
			if err != nil {
				return nil, fmt.Errorf("annotate Evolution webhook batch part %d: %w", index, err)
			}
		}
		partEnvelope := envelope
		partEnvelope.Payload = annotatedPayload
		lane, occurredAt := evolutionWebhookProcessingLane(partEnvelope)
		if receiptEffects && occurredAt != nil && evolutionWebhookOccurredInLiveWindow(envelope.ReceivedAt, *occurredAt) {
			lane = evolutionWebhookLaneLive
		}
		partKey := envelope.EventKey
		if index > 0 {
			partKey = evolutionWebhookBatchPartEventKey(envelope.EventKey, index, payloadPart)
		}
		parts = append(parts, evolutionWebhookDurablePart{
			EventKey:           partKey,
			EventType:          envelope.EventType,
			Payload:            json.RawMessage(annotatedPayload),
			ProcessingLane:     lane,
			ProviderOccurredAt: occurredAt,
			ReceivedAt:         envelope.ReceivedAt,
			Ordinal:            index,
		})
	}
	return parts, nil
}

func splitEvolutionWebhookMessageBatch(payload []byte) ([][]byte, bool, error) {
	decoded, err := decodeNativeEvolutionPayload(payload)
	if err != nil {
		return nil, false, nil
	}
	locations := evolutionWebhookMessageListLocations(decoded)
	if len(locations) != 1 {
		return nil, false, nil
	}
	location := locations[0]
	if len(location.values) < 2 || len(location.values) > evolutionWebhookMaxSplitMessages {
		return nil, false, nil
	}
	if messages := extractNativeEvolutionMessages(decoded); len(messages) != len(location.values) {
		// Fail closed when a provider shape contains wrappers or unknown members.
		// The original callback remains durable as one row; nothing is discarded.
		return nil, false, nil
	}

	parts := make([][]byte, 0, len(location.values))
	for _, value := range location.values {
		clone := cloneEvolutionWebhookMap(decoded)
		if location.nestedKey == "" {
			clone[location.topLevelKey] = []any{value}
		} else {
			container := cloneEvolutionWebhookMap(mapFromAny(clone[location.topLevelKey]))
			if len(container) == 0 {
				return nil, false, nil
			}
			container[location.nestedKey] = []any{value}
			clone[location.topLevelKey] = container
		}
		encoded, err := json.Marshal(clone)
		if err != nil {
			return nil, false, fmt.Errorf("encode Evolution webhook message batch member: %w", err)
		}
		verified, err := decodeNativeEvolutionPayload(encoded)
		if err != nil || len(extractNativeEvolutionMessages(verified)) != 1 {
			return nil, false, nil
		}
		parts = append(parts, encoded)
	}
	return parts, true, nil
}

func evolutionWebhookMessageListLocations(payload map[string]any) []evolutionWebhookMessageListLocation {
	locations := make([]evolutionWebhookMessageListLocation, 0, 2)
	for _, key := range []string{"messages", "Messages", "message", "Message"} {
		if values, ok := payload[key].([]any); ok && len(values) > 0 {
			locations = append(locations, evolutionWebhookMessageListLocation{topLevelKey: key, values: values})
		}
	}
	for _, dataKey := range []string{"data", "Data"} {
		if values, ok := payload[dataKey].([]any); ok && len(values) > 0 {
			locations = append(locations, evolutionWebhookMessageListLocation{topLevelKey: dataKey, values: values})
			continue
		}
		data := mapFromAny(payload[dataKey])
		if len(data) == 0 {
			continue
		}
		for _, key := range []string{"messages", "Messages", "message", "Message"} {
			if values, ok := data[key].([]any); ok && len(values) > 0 {
				locations = append(locations, evolutionWebhookMessageListLocation{topLevelKey: dataKey, nestedKey: key, values: values})
			}
		}
	}
	return locations
}

func cloneEvolutionWebhookMap(payload map[string]any) map[string]any {
	clone := make(map[string]any, len(payload))
	for key, value := range payload {
		clone[key] = value
	}
	return clone
}

func annotateEvolutionWebhookRouting(payload []byte) ([]byte, error) {
	decoded, err := decodeNativeEvolutionPayload(payload)
	if err != nil {
		return nil, err
	}
	delete(decoded, evolutionWebhookRoutingMetaKey)
	decoded[evolutionWebhookRoutingMetaKey] = map[string]any{
		"routing_key":   evolutionWebhookPayloadRoutingKey(decoded),
		"epoch_capable": true,
	}
	return json.Marshal(decoded)
}

func attachEvolutionWebhookRoutingSnapshots(
	ctx context.Context,
	tx pgx.Tx,
	session evolutionWebhookSession,
	parts []evolutionWebhookDurablePart,
	processingEpoch int,
	postFormGuardEnabled bool,
	legacyNativeCompat bool,
	liveBoundDeadBacklogBypass bool,
) ([]evolutionWebhookDurablePart, error) {
	const captureArguments = `(
		$1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8::text[], nullif($9, ''),
		$10, nullif($11, ''), $12, $13, $14, nullif($15, '')::uuid,
		nullif($16, '')::uuid, nullif($17, '')::uuid, $18::integer
	)::text`
	result := make([]evolutionWebhookDurablePart, len(parts))
	copy(result, parts)
	nativeSession := nativeEvolutionSession{
		ID:             session.ID,
		OrganizationID: session.OrganizationID,
	}
	for index := range result {
		decoded, err := decodeNativeEvolutionPayload(result[index].Payload)
		if err != nil {
			return nil, err
		}
		parsedMessages := extractNativeEvolutionMessages(decoded)
		messages := withoutNativeEvolutionEncryptedEditControls(withoutNativeEvolutionHistorySyncControls(parsedMessages))
		messages = withoutNativeEvolutionGroupMessages(messages)
		allowLiveBoundCapture := liveBoundDeadBacklogBypass && legacyNativeCompat &&
			len(parsedMessages) == 1 && len(extractNativeEvolutionStatuses(decoded)) == 0
		metadata := mapFromAny(decoded[evolutionWebhookRoutingMetaKey])
		schedulingRoutingKey := strings.TrimSpace(stringFromAny(metadata["routing_key"]))
		if schedulingRoutingKey == "" {
			return nil, errors.New("direct WhatsApp provider message is missing a routing key")
		}
		snapshots := make([]map[string]any, 0, len(messages))
		partEpoch := processingEpoch
		for _, message := range messages {
			message = nativeIngressMessageWithPostFormGuard(message, postFormGuardEnabled)
			if message.IdentityPNConflict {
				// Keep the signed callback durable, but never freeze a destination,
				// predecessor or intake rule for contradictory contact evidence.
				if _, err := tx.Exec(ctx, `insert into private.whatsapp_webhook_ignored_events
					(organization_id,session_id,event_key,reason) values($1::uuid,$2::uuid,$3,$4)
					on conflict(organization_id,session_id,event_key) do nothing`,
					session.OrganizationID, session.ID, result[index].EventKey, whatsappPNConflictReason); err != nil {
					return nil, err
				}
				if stringFromAny(metadata["identity_quarantine_reason"]) != whatsappPNRouteConflictReason {
					metadata["identity_quarantine_reason"] = whatsappPNConflictReason
				}
				continue
			}
			if message.ProviderMessageIDSynthetic || strings.TrimSpace(message.ProviderMessageID) == "" {
				return nil, errors.New("direct WhatsApp provider message is missing an immutable provider id")
			}

			rule := nativeInboundRule{}
			if !message.FromMe {
				rule, err = findNativeInboundRule(ctx, tx, nativeSession, message)
				if err != nil {
					return nil, err
				}
				message.legacyContextualIntake = rule.ManagedProviderEventPending || rule.ManagedProviderEventHandled
				message = nativeIngressMessageWithPostFormGuard(message, postFormGuardEnabled)
				if err := lockNativeManagedInboundRuleForSnapshot(
					ctx,
					tx,
					nativeSession,
					message,
					rule,
				); err != nil {
					return nil, err
				}
			}
			canonicalIntakeProof := ""
			if nativeCTWAIntakeEligible(message) && !rule.ManagedMessageDistribution &&
				strings.TrimSpace(rule.ManagedProviderEventLeadID) == "" {
				confirmationMethod := nativeCTWAAdConfirmationMethod(message)
				if confirmationMethod == "" {
					return nil, errors.New("click-to-WhatsApp intake is missing canonical provider proof")
				}
				propertyID, propertyErr := resolveNativeCampaignProperty(
					ctx,
					tx,
					session.OrganizationID,
					message.CampaignPropertyCode,
				)
				if propertyErr != nil {
					return nil, propertyErr
				}
				intakeDestination, destinationErr := resolveNativeCTWAIntakeDestination(
					ctx,
					tx,
					nativeSession,
					message,
					propertyID,
				)
				if destinationErr != nil {
					return nil, destinationErr
				}
				// Manual inbound-rule targets are not a canonical intake decision.
				// Persist only the queue selected by the shared resolver and mark the
				// proof so both workers can distinguish it from pre-release snapshots.
				rule = nativeInboundRule{CanonicalIntakeResolved: true}
				if intakeDestination.RoundRobinID != nil {
					rule.TargetRoundRobinID = *intakeDestination.RoundRobinID
				}
				canonicalIntakeProof = nativeCanonicalIntakeProofV1 + confirmationMethod
			}

			contextKind, contextProof, contextErr := nativeEvolutionIngressContext(message, rule, canonicalIntakeProof)
			if contextErr != nil {
				return nil, contextErr
			}

			aliases := uniqueStrings(append([]string{message.RemoteJID}, message.RemoteAliases...)...)
			if message.ContactPhone != "" {
				aliases = uniqueStrings(append(aliases,
					message.ContactPhone+"@s.whatsapp.net",
					message.ContactPhone+"@c.us",
				)...)
			}
			// The inbox scheduling key may intentionally collapse a mixed batch to
			// __session__. Binding provenance must stay scoped to the individual
			// contact or unrelated contacts could become one authorization chain.
			routingKey := evolutionWebhookMessageBindingRoutingKey(message)
			bindingEligible := !message.FromMe &&
				!message.IsReaction &&
				!message.IsDeletion &&
				!message.UnsupportedMessage &&
				routingKey != evolutionWebhookSessionRoute
			captureQuery := `select private.capture_whatsapp_webhook_routing_snapshot_v2` + captureArguments
			if allowLiveBoundCapture && bindingEligible && contextKind == "organic" && contextProof == "" &&
				liveBoundDeadBacklogCaptureEligible(result[index], message, rule, schedulingRoutingKey, routingKey) {
				captureQuery = `select private.capture_whatsapp_webhook_routing_snapshot_live_bound_v3` + captureArguments
			}
			var snapshotJSON string
			// A contradictory stored LID mapping must quarantine only this part.
			// Savepoint rollback removes any work/locks of the failed freeze while
			// retaining already admitted valid siblings in the outer transaction.
			freezeTx, err := tx.Begin(ctx)
			if err != nil {
				return nil, err
			}
			err = freezeTx.QueryRow(ctx, captureQuery,
				session.OrganizationID,
				session.ID,
				message.ProviderMessageID,
				result[index].EventKey,
				result[index].ProcessingLane,
				routingKey,
				bindingEligible,
				aliases,
				message.ContactPhone,
				contextKind,
				contextProof,
				rule.ManagedMessageDistribution,
				rule.ManagedProviderEventPending,
				rule.ManagedProviderEventHandled,
				rule.ID,
				rule.TargetRoundRobinID,
				rule.ManagedProviderEventLeadID,
				processingEpoch,
			).Scan(&snapshotJSON)
			if err != nil {
				if rollbackErr := freezeTx.Rollback(ctx); rollbackErr != nil {
					return nil, errors.Join(err, rollbackErr)
				}
				if !isWhatsAppContactPNConflictError(err) {
					return nil, err
				}
				if _, err := tx.Exec(ctx, `insert into private.whatsapp_webhook_ignored_events
					(organization_id,session_id,event_key,reason) values($1::uuid,$2::uuid,$3,$4)
					on conflict(organization_id,session_id,event_key) do update set reason=excluded.reason`,
					session.OrganizationID, session.ID, result[index].EventKey, whatsappPNRouteConflictReason); err != nil {
					return nil, err
				}
				metadata["identity_quarantine_reason"] = whatsappPNRouteConflictReason
				var ids []string
				if existing, ok := metadata["identity_quarantined_provider_message_ids"].([]string); ok {
					ids = existing
				}
				metadata["identity_quarantined_provider_message_ids"] = uniqueStrings(append(ids, message.ProviderMessageID)...)
				continue
			}
			if err := freezeTx.Commit(ctx); err != nil {
				return nil, err
			}
			var snapshot map[string]any
			if err := json.Unmarshal([]byte(snapshotJSON), &snapshot); err != nil {
				return nil, fmt.Errorf("decode immutable WhatsApp routing snapshot: %w", err)
			}
			if legacyNativeCompat && strings.TrimSpace(stringFromAny(snapshot["unlinked_capture_policy"])) != "" {
				return nil, errLegacyNativeCaptureSnapshot
			}
			if version, ok := snapshot["version"].(float64); !ok || version != 1 {
				return nil, errors.New("immutable WhatsApp routing snapshot has an unsupported version")
			}
			// A provider replay can return a snapshot captured before cutover.
			// Keep that event in its original epoch instead of giving old work
			// a new path to processing.
			snapshotEpoch := 0
			if value, exists := snapshot["processing_epoch"]; exists {
				parsed, ok := value.(float64)
				if !ok || (parsed != 0 && parsed != 1) {
					return nil, errors.New("immutable WhatsApp routing snapshot has an invalid processing epoch")
				}
				snapshotEpoch = int(parsed)
			}
			if len(snapshots) > 0 && snapshotEpoch != partEpoch {
				return nil, errors.New("Evolution webhook callback mixes processing epochs in one inbox part")
			}
			partEpoch = snapshotEpoch
			snapshots = append(snapshots, snapshot)
		}

		metadata["routing_snapshot"] = evolutionWebhookRoutingSnapshotEnvelope{
			Version:  1,
			Messages: snapshots,
		}
		decoded[evolutionWebhookRoutingMetaKey] = metadata
		encoded, err := json.Marshal(decoded)
		if err != nil {
			return nil, err
		}
		result[index].Payload = encoded
		result[index].ProcessingEpoch = partEpoch
	}
	return result, nil
}

// lockNativeManagedInboundRuleForSnapshot closes the mutable-rule gap between
// rule selection and the durable routing snapshot. Queue/rule writers lock the
// parent queue FOR UPDATE; holding it FOR SHARE while reselecting the winning
// managed rule makes either the configuration mutation or this ACK win in a
// deterministic order. The locks remain held by the ingress transaction until
// the inbox and routing snapshot commit together.
func lockNativeManagedInboundRuleForSnapshot(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	message nativeEvolutionMessage,
	rule nativeInboundRule,
) error {
	if !rule.ManagedMessageDistribution {
		return nil
	}
	ruleID := strings.TrimSpace(rule.ID)
	roundRobinID := strings.TrimSpace(rule.TargetRoundRobinID)
	if ruleID == "" || roundRobinID == "" {
		return errors.New("managed WhatsApp routing rule is missing immutable context")
	}

	var lockedRuleID string
	var lockedRoundRobinID string
	err := tx.QueryRow(ctx, `
		with locked_queue as materialized (
		  select queue.id
		  from public.round_robins as queue
		  where queue.organization_id = $1::uuid
		    and queue.id = $3::uuid
		    and queue.deleted_at is null
		    and coalesce(queue.is_active, true) = true
		    and lower(btrim(coalesce(
		      queue.settings->>'require_checkin',
		      'false'
		    ))) not in ('true', '1', 'yes')
		  for share
		)
		select
		  inbound_rule.id::text,
		  inbound_rule.target_round_robin_id::text
		from locked_queue
		join public.whatsapp_inbound_rules as inbound_rule
		  on inbound_rule.organization_id = $1::uuid
		 and inbound_rule.session_id = $2::uuid
		 and inbound_rule.target_round_robin_id = locked_queue.id
		join public.round_robin_rules as managed_rule
		  on managed_rule.organization_id = inbound_rule.organization_id
		 and managed_rule.id = inbound_rule.id
		 and managed_rule.round_robin_id = locked_queue.id
		where coalesce(inbound_rule.is_active, true) = true
		  and lower(btrim(coalesce(inbound_rule.match_type, ''))) = 'contains'
		  and lower(btrim(coalesce(inbound_rule.match_field, 'message'))) = 'message'
		  and btrim(coalesce(inbound_rule.match_value, '')) <> ''
		  and coalesce(managed_rule.is_active, true) = true
		  and coalesce(
		    nullif(managed_rule.match_type, ''),
		    managed_rule.conditions->>'match_type',
		    managed_rule.name,
		    ''
		  ) = 'whatsapp_message_contains'
		  and coalesce(
		    nullif(btrim(managed_rule.match->>'whatsapp_session_id'), ''),
		    nullif(btrim(
		      managed_rule.conditions->'match'->>'whatsapp_session_id'
		    ), '')
		  ) = $2::uuid::text
		  and lower(btrim(inbound_rule.match_value)) = lower(btrim(coalesce(
		    nullif(managed_rule.match_value, ''),
		    managed_rule.conditions->>'match_value',
		    ''
		  )))
		  and position(
		    lower(btrim(inbound_rule.match_value))
		    in lower(btrim($4))
		  ) > 0
		order by inbound_rule.priority desc, inbound_rule.created_at asc,
		  inbound_rule.id asc
		limit 1
		for share of inbound_rule, managed_rule
	`, session.OrganizationID, session.ID, roundRobinID, message.Content).Scan(
		&lockedRuleID,
		&lockedRoundRobinID,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return errors.New("managed WhatsApp routing rule changed before durable snapshot")
	}
	if err != nil {
		return err
	}
	if lockedRuleID != ruleID || lockedRoundRobinID != roundRobinID {
		return errors.New("managed WhatsApp routing winner changed before durable snapshot")
	}
	return nil
}

func evolutionWebhookPayloadRoutingKey(payload map[string]any) string {
	messages := withoutNativeEvolutionEncryptedEditControls(withoutNativeEvolutionGroupMessages(extractNativeEvolutionMessages(payload)))
	if len(messages) == 0 {
		return evolutionWebhookStatusRoutingKey(payload)
	}
	route := ""
	for _, message := range messages {
		candidate := evolutionWebhookMessageBindingRoutingKey(message)
		if candidate == evolutionWebhookSessionRoute {
			return evolutionWebhookSessionRoute
		}
		if route == "" {
			route = candidate
			continue
		}
		if route != candidate {
			return evolutionWebhookSessionRoute
		}
	}
	return route
}

func evolutionWebhookMessageBindingRoutingKey(message nativeEvolutionMessage) string {
	// The parser promotes a known LID to its SenderPN-backed canonical JID, but
	// retains the original provider identity in RemoteAliases. Route by that
	// opaque identity whenever present so the causal chain does not change when
	// SenderPN first appears on a later callback.
	for _, alias := range uniqueStrings(append([]string{message.RemoteJID}, message.RemoteAliases...)...) {
		remoteJID := normalizeRemoteAlias(alias)
		if remoteJID == "" || !isOpaqueWhatsAppJID(remoteJID) {
			continue
		}
		// A LID can gain SenderPN on a later callback. Prefer the stable primary
		// identity so pre-ACK LID -> LID+phone events remain one causal route;
		// SQL still resolves the known alias to its canonical conversation.
		route := "jid:" + remoteJID
		if len(route) <= evolutionWebhookMaxRoutingBytes {
			return route
		}
	}
	// ContactPhone was already normalized by the identity parser. Do not run a
	// bare international number through locale-sensitive canonicalization a
	// second time or two callbacks could receive different ordering keys.
	if phone := normalizeDigits(message.ContactPhone); len(phone) >= 8 && len(phone) <= 20 {
		route := "phone:" + phone
		if len(route) <= evolutionWebhookMaxRoutingBytes {
			return route
		}
	}
	if remoteJID := normalizeRemoteAlias(message.RemoteJID); remoteJID != "" {
		// LIDs are opaque phone-wise but stable inside one Evolution session.
		// Keeping the full normalized JID avoids merging distinct LIDs while still
		// allowing a known alias to form the same predecessor chain.
		route := "jid:" + remoteJID
		if len(route) <= evolutionWebhookMaxRoutingBytes {
			return route
		}
	}
	return evolutionWebhookSessionRoute
}

func evolutionWebhookStatusRoutingKey(payload map[string]any) string {
	data := nativeFirstValue(payload, "data", "Data")
	dataMap := mapFromAny(data)
	candidates := []any{
		nativeFirstValue(dataMap, "statuses", "Statuses"),
		nativeFirstValue(dataMap, "status", "Status"),
		nativeFirstValue(dataMap, "receipts", "Receipts"),
		data,
	}
	route := ""
	for _, candidate := range candidates {
		for _, entry := range nativeObjectList(candidate) {
			ids := nativeStringList(nativeFirstValue(entry, "MessageIDs", "messageIds", "message_ids"))
			ids = append(ids, firstString(entry, "messageId", "message_id", "id", "ID", "key.id", "Key.ID"))
			status := nativeProviderStatus(firstNonEmpty(
				firstString(entry, "status", "Status", "state", "State", "ack", "Ack", "type", "Type"),
				firstString(payload, "state", "State", "status", "Status"),
			))
			if len(uniqueStrings(ids...)) == 0 || status == "" {
				continue
			}

			chat := firstNonEmpty(
				firstString(entry, "Chat", "chat", "chatId", "chat_id", "key.remoteJid", "Key.RemoteJID"),
				firstString(entry, "remoteJid", "RemoteJID", "remote_jid"),
			)
			isGroup, _ := nativeBool(nativeFirstValue(entry, "IsGroup", "isGroup", "is_group"))
			normalizedChat := normalizeRemoteAlias(chat)
			lowerChat := strings.ToLower(normalizedChat)
			if isGroup || normalizedChat == "" || strings.Contains(lowerChat, "@g.us") || strings.Contains(lowerChat, "@broadcast") {
				return evolutionWebhookSessionRoute
			}

			candidateRoute := "receipt:" + normalizedChat
			if len(candidateRoute) > evolutionWebhookMaxRoutingBytes {
				return evolutionWebhookSessionRoute
			}
			if route == "" {
				route = candidateRoute
				continue
			}
			if route != candidateRoute {
				return evolutionWebhookSessionRoute
			}
		}
	}
	if route == "" {
		return evolutionWebhookSessionRoute
	}
	return route
}

func evolutionWebhookBatchPartEventKey(eventKey string, index int, payload []byte) string {
	hash := sha256.New()
	_, _ = hash.Write([]byte(eventKey))
	_, _ = hash.Write([]byte{0})
	_, _ = hash.Write([]byte(fmt.Sprintf("%d", index)))
	_, _ = hash.Write([]byte{0})
	_, _ = hash.Write(payload)
	return "evolution_go_part:" + hex.EncodeToString(hash.Sum(nil))
}

func evolutionWebhookProviderPayload(payload []byte) []byte {
	decoded, err := decodeNativeEvolutionPayload(payload)
	if err != nil {
		return payload
	}
	delete(decoded, evolutionWebhookRoutingMetaKey)
	encoded, err := json.Marshal(decoded)
	if err != nil {
		return payload
	}
	return encoded
}

// evolutionWebhookProcessingLane keeps recently-created provider messages out
// of a historical replay backlog. Current media is also live: the native
// processor only persists its placeholder and enqueues an isolated download,
// so a slow video or audio transfer cannot hold the inbox lane. Existing rows
// remain in the backlog lane and no row is discarded: the worker reserves
// capacity for both lanes.
//
// A provider timestamp is mandatory for the live lane. This prevents a delayed
// reconnect replay from entering the live lane merely because it reached the
// API now. Known mixed message arrays are split before this classifier runs; a
// defensive any-current fallback prevents an unknown batch shape from holding
// current text behind historical members.
func evolutionWebhookProcessingLane(envelope evolutionWebhookEnvelope) (string, *time.Time) {
	payload, err := decodeNativeEvolutionPayload(envelope.Payload)
	if err != nil {
		return evolutionWebhookLaneBacklog, nil
	}
	messages := withoutNativeEvolutionEncryptedEditControls(withoutNativeEvolutionHistorySyncControls(extractNativeEvolutionMessages(payload)))
	messages = withoutNativeEvolutionGroupMessages(messages)
	if len(messages) == 0 {
		statuses := extractNativeEvolutionStatuses(payload)
		if len(statuses) == 0 {
			return evolutionWebhookLaneBacklog, nil
		}
		providerOccurredAt, present := nativeEvolutionStatusProviderOccurredAt(payload)
		if !present {
			return evolutionWebhookLaneBacklog, nil
		}
		providerOccurredAt = providerOccurredAt.UTC()
		// Fresh direct-chat receipts keep delivery state truthful in the CRM. A
		// contact-scoped routing key prevents them from serializing unrelated
		// messages in the same WhatsApp session. Broadcast, group, ambiguous and
		// replayed receipts remain in backlog.
		if evolutionWebhookStatusRoutingKey(payload) != evolutionWebhookSessionRoute &&
			evolutionWebhookOccurredInLiveWindow(envelope.ReceivedAt, providerOccurredAt) {
			return evolutionWebhookLaneLive, &providerOccurredAt
		}
		return evolutionWebhookLaneBacklog, &providerOccurredAt
	}

	receivedAt := envelope.ReceivedAt.UTC()
	if receivedAt.IsZero() {
		receivedAt = time.Now().UTC()
	}
	var earliestProviderTime *time.Time
	currentLatencyCritical := false
	for _, message := range messages {
		occurredAt, present := nativeEvolutionMessageProviderOccurredAt(message)
		if present {
			occurredAt = occurredAt.UTC()
			if earliestProviderTime == nil || occurredAt.Before(*earliestProviderTime) {
				copyOfOccurredAt := occurredAt
				earliestProviderTime = &copyOfOccurredAt
			}
		}
		if !nativeEvolutionMessageIsLatencyCritical(message) || !present {
			continue
		}
		if evolutionWebhookOccurredInLiveWindow(receivedAt, occurredAt) {
			currentLatencyCritical = true
		}
	}
	if currentLatencyCritical {
		return evolutionWebhookLaneLive, earliestProviderTime
	}
	return evolutionWebhookLaneBacklog, earliestProviderTime
}

func nativeEvolutionMessageIsLatencyCritical(message nativeEvolutionMessage) bool {
	if message.IsGroup ||
		message.UnsupportedID ||
		message.UnsupportedMessage ||
		message.IsReaction ||
		message.IsDeletion {
		return false
	}

	messageType := strings.ToLower(strings.TrimSpace(message.MessageType))
	if nativeIsMediaType(messageType) {
		return true
	}
	return messageType == "text" && strings.TrimSpace(message.Content) != ""
}

func evolutionWebhookOccurredInLiveWindow(receivedAt time.Time, occurredAt time.Time) bool {
	receivedAt = receivedAt.UTC()
	if receivedAt.IsZero() {
		receivedAt = time.Now().UTC()
	}
	occurredAt = occurredAt.UTC()
	return !occurredAt.Before(receivedAt.Add(-evolutionWebhookLiveWindow)) && !occurredAt.After(receivedAt.Add(5*time.Minute))
}

func nativeEvolutionMessageProviderOccurredAt(message nativeEvolutionMessage) (time.Time, bool) {
	info := nativeFirstMap(message.Raw, "Info", "info")
	value := nativeFirstValue(info, "Timestamp", "timestamp")
	if value == nil {
		value = nativeFirstValue(message.Raw, "messageTimestamp", "timestamp", "createdAt", "created_at")
	}
	occurredAt := nativeTimestamp(value)
	return occurredAt, !occurredAt.IsZero()
}

func nativeEvolutionStatusProviderOccurredAt(payload map[string]any) (time.Time, bool) {
	data := nativeFirstValue(payload, "data", "Data")
	dataMap := mapFromAny(data)
	candidates := []any{
		nativeFirstValue(dataMap, "statuses", "Statuses"),
		nativeFirstValue(dataMap, "status", "Status"),
		nativeFirstValue(dataMap, "receipts", "Receipts"),
		data,
	}
	var earliest time.Time
	for _, candidate := range candidates {
		for _, entry := range nativeObjectList(candidate) {
			ids := nativeStringList(nativeFirstValue(entry, "MessageIDs", "messageIds", "message_ids"))
			ids = append(ids, firstString(entry, "messageId", "message_id", "id", "ID", "key.id", "Key.ID"))
			status := nativeProviderStatus(firstNonEmpty(
				firstString(entry, "status", "Status", "state", "State", "ack", "Ack", "type", "Type"),
				firstString(payload, "state", "State", "status", "Status"),
			))
			if len(uniqueStrings(ids...)) == 0 || status == "" {
				continue
			}
			occurredAt := nativeTimestamp(nativeFirstValue(entry, "timestamp", "Timestamp", "time", "date"))
			if occurredAt.IsZero() {
				continue
			}
			if earliest.IsZero() || occurredAt.Before(earliest) {
				earliest = occurredAt
			}
		}
	}
	return earliest, !earliest.IsZero()
}

const (
	evolutionWebhookStateRankQRCode   = 1
	evolutionWebhookStateRankTerminal = 2
)

type evolutionWebhookSessionState struct {
	Handled           bool
	QRCode            string
	Status            string
	ConnectionError   string
	PhoneNumber       string
	ProfileName       string
	OccurredAt        time.Time
	ProviderTimestamp bool
	Rank              int
	EventKey          string
}

func evolutionWebhookInlineSessionState(envelope evolutionWebhookEnvelope) (evolutionWebhookSessionState, error) {
	payload, err := decodeNativeEvolutionPayload(envelope.Payload)
	if err != nil {
		return evolutionWebhookSessionState{}, err
	}
	event := nativeEvolutionEventName(payload, envelope.EventType)
	compactEvent := strings.NewReplacer(".", "", "_", "", "-", "", " ", "").Replace(strings.ToLower(event))
	if compactEvent == "pairsuccess" {
		return evolutionWebhookSessionState{}, nil
	}
	if compactEvent == "qrtimeout" {
		// QR_TIMEOUT is a provider lifecycle pulse, not a lead message. The
		// provider emits another QRCODE while attempts remain, so persisting every
		// timeout only creates backlog and clearing the current QR here would make
		// the pairing UI flicker between attempts.
		return evolutionWebhookSessionState{Handled: true}, nil
	}
	isSessionEvent := strings.Contains(compactEvent, "connection") ||
		strings.Contains(compactEvent, "instance") ||
		strings.Contains(compactEvent, "session") ||
		compactEvent == "connected" ||
		compactEvent == "disconnected" ||
		compactEvent == "loggedout"

	connectionStatus, connectionRecognized, connectionError := nativeEvolutionConnectionStatus(payload, event)
	if !connectionRecognized {
		switch compactEvent {
		case "connected":
			connectionStatus, connectionRecognized = "connected", true
		case "disconnected", "loggedout":
			connectionStatus, connectionRecognized = "disconnected", true
		}
	}
	eventAt, providerTimestamp := evolutionWebhookEventOccurredAt(payload, envelope.ReceivedAt)

	qrCode := nativeEvolutionQRCode(payload)
	isQRCodeEvent := strings.Contains(compactEvent, "qr") ||
		(isSessionEvent && connectionRecognized && connectionStatus == "qr_ready")
	if isQRCodeEvent && strings.TrimSpace(qrCode) != "" {
		return evolutionWebhookSessionState{
			Handled:           true,
			QRCode:            qrCode,
			Status:            "qr_ready",
			OccurredAt:        eventAt,
			ProviderTimestamp: providerTimestamp,
			Rank:              evolutionWebhookStateRankQRCode,
			EventKey:          envelope.EventKey,
		}, nil
	}
	if isSessionEvent && connectionRecognized && connectionStatus != "" && connectionStatus != "qr_ready" {
		// Terminal state retries without a provider timestamp cannot be ordered
		// safely against newer connection events. Keep them in the durable inbox,
		// where event_key deduplication and FIFO processing preserve causality.
		if !providerTimestamp {
			return evolutionWebhookSessionState{}, nil
		}
		data := nativeFirstMap(payload, "data", "Data")
		jid := firstNonEmpty(
			firstString(data, "jid", "JID", "phone", "Phone", "user.id"),
			firstString(payload, "jid", "JID", "phone", "Phone", "user.id"),
		)
		phoneNumber := ""
		if phone, valid := phoneFromIdentityValue(jid); valid {
			phoneNumber = phone
		}
		return evolutionWebhookSessionState{
			Handled:         true,
			Status:          connectionStatus,
			ConnectionError: connectionError,
			PhoneNumber:     phoneNumber,
			ProfileName: firstNonEmpty(
				firstString(data, "pushName", "name", "profileName"),
				firstString(payload, "pushName", "name", "profileName"),
			),
			OccurredAt:        eventAt,
			ProviderTimestamp: providerTimestamp,
			Rank:              evolutionWebhookStateRankTerminal,
			EventKey:          envelope.EventKey,
		}, nil
	}
	return evolutionWebhookSessionState{}, nil
}

func evolutionWebhookEventOccurredAt(payload map[string]any, receivedAt time.Time) (time.Time, bool) {
	if receivedAt.IsZero() {
		receivedAt = time.Now().UTC()
	} else {
		receivedAt = receivedAt.UTC()
	}
	providerTime := nativeTimestamp(nativeFirstValue(
		payload,
		"date_time", "dateTime", "event_time", "eventTime", "event_timestamp", "eventTimestamp", "timestamp", "Timestamp",
		"data.date_time", "data.dateTime", "data.event_time", "data.eventTime", "data.event_timestamp", "data.eventTimestamp",
		"Data.date_time", "Data.dateTime", "Data.event_time", "Data.eventTime", "Data.event_timestamp", "Data.eventTimestamp",
	))
	// A future provider clock must not pin the session state indefinitely.
	if providerTime.IsZero() || providerTime.After(receivedAt.Add(5*time.Minute)) {
		return receivedAt, false
	}
	return providerTime.UTC(), true
}

func evolutionWebhookSessionStateNewer(candidate evolutionWebhookSessionState, current evolutionWebhookSessionState) bool {
	if !candidate.OccurredAt.Equal(current.OccurredAt) {
		return candidate.OccurredAt.After(current.OccurredAt)
	}
	if candidate.Rank != current.Rank {
		return candidate.Rank > current.Rank
	}
	return candidate.EventKey > current.EventKey
}

func (repo Repository) applyEvolutionWebhookSessionState(ctx context.Context, session evolutionWebhookSession, state evolutionWebhookSessionState) error {
	eventMillis := state.OccurredAt.UTC().UnixMilli()
	if state.QRCode != "" {
		_, err := repo.db.Pool().Exec(ctx, `
		update public.whatsapp_sessions
		set status = 'qr_ready',
		    qr_code = $3,
		    advanced_settings = coalesce(advanced_settings, '{}'::jsonb) || jsonb_build_object(
		      'qr_code', $3,
		      'qr_updated_at', to_timestamp($4::double precision / 1000.0),
		      'webhook_state_event_at_ms', $4::bigint,
		      'webhook_state_event_rank', $5::integer,
		      'webhook_state_event_key', $6,
		      'webhook_state_has_provider_timestamp', $7::boolean
		    ),
		    updated_at = now()
		where organization_id = $1::uuid
		  and id = $2::uuid
		  and provider = 'evolution_go'
		  and coalesce(is_active, true) = true
		  and coalesce(status, '') <> 'deleted'
		  and coalesce(status, '') <> 'connected'
		  and not (
		    lower(coalesce(advanced_settings->>'auto_reconnect_enabled', 'true')) = 'false'
		    and lower(coalesce(advanced_settings->>'auto_reconnect_blocked_reason', '')) = 'user_logged_out'
		  )
		  and (
		    case
		      when coalesce(advanced_settings->>'webhook_state_event_at_ms', '') ~ '^[0-9]{1,19}$'
		        then (advanced_settings->>'webhook_state_event_at_ms')::bigint
		      else 0::bigint
		    end,
		    case
		      when coalesce(advanced_settings->>'webhook_state_event_rank', '') ~ '^[0-9]{1,3}$'
		        then (advanced_settings->>'webhook_state_event_rank')::integer
		      else 0::integer
		    end,
		    coalesce(advanced_settings->>'webhook_state_event_key', '')
		  ) < ($4::bigint, $5::integer, $6::text)
	`, session.OrganizationID, session.ID, state.QRCode, eventMillis, state.Rank, state.EventKey, state.ProviderTimestamp)
		return err
	}

	if state.Status == "" {
		return nil
	}
	tx, err := repo.db.Pool().Begin(ctx)
	if err != nil {
		return err
	}
	defer func() { _ = tx.Rollback(ctx) }()

	result, err := tx.Exec(ctx, `
		update public.whatsapp_sessions
		set status = $3,
		    qr_code = null,
		    phone_number = case when $3 = 'connected' then coalesce(nullif($4, ''), phone_number) else phone_number end,
		    profile_name = case when $3 = 'connected' then coalesce(nullif($5, ''), profile_name) else profile_name end,
		    last_connected_at = case when $3 = 'connected' then now() else last_connected_at end,
		    last_error = nullif($6, ''),
		    advanced_settings = (coalesce(advanced_settings, '{}'::jsonb) - 'qr_code' - 'qr_updated_at') || jsonb_build_object(
		      'webhook_state_event_at_ms', $7::bigint,
		      'webhook_state_event_rank', $8::integer,
		      'webhook_state_event_key', $9,
		      'webhook_state_has_provider_timestamp', $10::boolean
		    ),
		    updated_at = now()
		where organization_id = $1::uuid
		  and id = $2::uuid
		  and provider = 'evolution_go'
		  and coalesce(is_active, true) = true
		  and coalesce(status, '') <> 'deleted'
		  and (
		    $3 not in ('connected', 'qr_ready')
		    or not (
		      lower(coalesce(advanced_settings->>'auto_reconnect_enabled', 'true')) = 'false'
		      and lower(coalesce(advanced_settings->>'auto_reconnect_blocked_reason', '')) = 'user_logged_out'
		    )
		  )
		  and (
		    case
		      when coalesce(advanced_settings->>'webhook_state_event_at_ms', '') ~ '^[0-9]{1,19}$'
		        then (advanced_settings->>'webhook_state_event_at_ms')::bigint
		      else 0::bigint
		    end,
		    case
		      when coalesce(advanced_settings->>'webhook_state_event_rank', '') ~ '^[0-9]{1,3}$'
		        then (advanced_settings->>'webhook_state_event_rank')::integer
		      else 0::integer
		    end,
		    coalesce(advanced_settings->>'webhook_state_event_key', '')
		  ) < ($7::bigint, $8::integer, $9::text)
	`, session.OrganizationID, session.ID, state.Status, state.PhoneNumber, state.ProfileName, state.ConnectionError, eventMillis, state.Rank, state.EventKey, state.ProviderTimestamp)
	if err != nil {
		return err
	}
	reconnected := state.Status == "connected" && result.RowsAffected() > 0

	// A disconnected provider moves durable sends into retry backoff. Once a
	// newer provider event proves the session connected again, make those rows
	// immediately eligible and wake the worker instead of adding up to five
	// minutes of avoidable post-reconnect latency.
	if reconnected {
		if _, err := tx.Exec(
			ctx,
			releaseWhatsAppOutboxRetriesAfterReconnectQuery,
			session.OrganizationID,
			session.ID,
		); err != nil {
			return fmt.Errorf("release WhatsApp outbox retry after reconnect: %w", err)
		}
		// Only a causally newer, tuple-CAS accepted event may release a
		// definitive-disconnect media fence. An outcome-unknown download keeps
		// its full cooldown because connected does not prove detached work ended.
		// The timestamp condition also protects a quarantine created after this
		// provider event but before its delayed webhook was processed.
		if _, err := tx.Exec(ctx, `
			delete from private.whatsapp_media_session_quarantine
			where session_id = $1::uuid
			  and reason = 'media_provider_disconnected'
			  and updated_at <= $2::timestamptz
		`, session.ID, state.OccurredAt.UTC()); err != nil {
			return fmt.Errorf("release WhatsApp media disconnect quarantine after reconnect: %w", err)
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if reconnected {
		wakeWhatsAppOutboxWorker()
		wakeWhatsAppMediaWorker()
	}
	return nil
}

func (repo Repository) evolutionWebhookSession(ctx context.Context, sessionID string) (evolutionWebhookSession, error) {
	var session evolutionWebhookSession
	err := repo.db.Pool().QueryRow(ctx, `
		select
			id::text,
			organization_id::text,
			coalesce(instance_id, ''),
			coalesce(instance_name, ''),
			coalesce(advanced_settings->>'token', ''),
			coalesce(advanced_settings->>'webhook_token', ''),
			coalesce(status, ''),
			coalesce(is_active, true)
		from public.whatsapp_sessions
		where id = $1::uuid
		  and provider = 'evolution_go'
		limit 1
	`, sessionID).Scan(
		&session.ID,
		&session.OrganizationID,
		&session.InstanceID,
		&session.InstanceName,
		&session.InstanceToken,
		&session.WebhookToken,
		&session.Status,
		&session.Active,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return evolutionWebhookSession{}, ErrSessionNotFound
	}
	return session, err
}

func evolutionWebhookEventKey(sessionID string, payload []byte) string {
	hash := sha256.New()
	_, _ = hash.Write([]byte(strings.TrimSpace(sessionID)))
	_, _ = hash.Write([]byte{0})
	_, _ = hash.Write(payload)
	return "evolution_go:" + hex.EncodeToString(hash.Sum(nil))
}

func secureWebhookTokenEqual(expected string, actual string) bool {
	expectedHash := sha256.Sum256([]byte(expected))
	actualHash := sha256.Sum256([]byte(actual))
	return subtle.ConstantTimeCompare(expectedHash[:], actualHash[:]) == 1
}

func hasEvolutionWebhookQueryCredential(query url.Values) bool {
	for name := range query {
		if isEvolutionWebhookCredentialName(name) {
			return true
		}
	}
	return false
}

func removeEvolutionWebhookQueryCredentials(query url.Values) {
	for name := range query {
		if isEvolutionWebhookCredentialName(name) {
			query.Del(name)
		}
	}
}

func isEvolutionWebhookCredentialName(name string) bool {
	switch strings.ToLower(strings.TrimSpace(name)) {
	case "webhook_token", "apikey", "token":
		return true
	default:
		return false
	}
}

func sanitizeEvolutionWebhookPayload(payload map[string]any) ([]byte, error) {
	removeEvolutionWebhookPayloadCredentials(payload)
	return json.Marshal(payload)
}

func removeEvolutionWebhookPayloadCredentials(value any) {
	switch typed := value.(type) {
	case map[string]any:
		for key, nested := range typed {
			normalized := strings.NewReplacer("_", "", "-", "").Replace(strings.ToLower(strings.TrimSpace(key)))
			switch normalized {
			case "instancetoken", "webhooktoken", "apikey", "accesstoken", "authorization", "signature", "vimobingress", "vimobretention":
				delete(typed, key)
				continue
			}
			removeEvolutionWebhookPayloadCredentials(nested)
		}
	case []any:
		for _, nested := range typed {
			removeEvolutionWebhookPayloadCredentials(nested)
		}
	}
}

func suppliedEvolutionWebhookHeaderTokens(headers http.Header) []string {
	tokens := make([]string, 0, 2)
	tokens = append(tokens, headers.Values("x-webhook-token")...)
	tokens = append(tokens, headers.Values("x-evolution-webhook-token")...)
	return tokens
}

func optionalEvolutionWebhookTokensMatch(expected string, candidates []string) bool {
	provided := false
	allMatch := true
	for _, candidate := range candidates {
		candidate = strings.TrimSpace(candidate)
		if candidate == "" {
			continue
		}
		provided = true
		// Do not short-circuit: compare every supplied credential in constant
		// time so a correct header cannot hide a conflicting query token.
		if !secureWebhookTokenEqual(expected, candidate) {
			allMatch = false
		}
	}
	return !provided || (strings.TrimSpace(expected) != "" && allMatch)
}

func authorizeEvolutionWebhookRouteSession(session evolutionWebhookSession, envelope evolutionWebhookEnvelope) error {
	if evolutionWebhookSessionInactive(session) {
		return errWebhookUnauthorized
	}
	if !optionalEvolutionWebhookTokensMatch(session.WebhookToken, envelope.WebhookHeaderTokens) {
		return errWebhookUnauthorized
	}
	if strings.TrimSpace(envelope.RouteInstanceID) == "" {
		return errWebhookSessionMismatch
	}
	if !evolutionWebhookInstanceMatches(session, evolutionWebhookEnvelope{RouteInstanceID: envelope.RouteInstanceID}) {
		return errWebhookSessionMismatch
	}
	return nil
}

func authorizeEvolutionWebhookEnvelopeSession(session evolutionWebhookSession, envelope evolutionWebhookEnvelope) error {
	if evolutionWebhookSessionInactive(session) {
		return errWebhookUnauthorized
	}
	if !optionalEvolutionWebhookTokensMatch(session.WebhookToken, envelope.WebhookHeaderTokens) {
		return errWebhookUnauthorized
	}
	if strings.TrimSpace(session.InstanceToken) == "" ||
		!secureWebhookTokenEqual(session.InstanceToken, strings.TrimSpace(envelope.InstanceToken)) {
		return errWebhookUnauthorized
	}
	if !evolutionWebhookInstanceMatches(session, envelope) {
		return errWebhookSessionMismatch
	}
	return nil
}

func evolutionWebhookInstanceMatches(session evolutionWebhookSession, envelope evolutionWebhookEnvelope) bool {
	expected := []string{session.InstanceID, session.InstanceName}
	return whatsappInstanceCandidatesMatch(expected, []string{envelope.RouteInstanceID}) &&
		whatsappInstanceCandidatesMatch(expected, []string{envelope.InstanceID, envelope.InstanceName})
}

func whatsappInstanceCandidatesMatch(expected []string, incoming []string) bool {
	for _, candidate := range incoming {
		candidate = strings.TrimSpace(candidate)
		if candidate == "" {
			continue
		}
		matched := false
		for _, allowed := range expected {
			if strings.TrimSpace(allowed) != "" && strings.EqualFold(candidate, strings.TrimSpace(allowed)) {
				matched = true
				break
			}
		}
		if !matched {
			return false
		}
	}
	return true
}
