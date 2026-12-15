package whatsapp

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/distribution"
)

const (
	webhookProcessorEdge           = "edge"
	webhookProcessorNative         = "native"
	webhookProcessorNativeFallback = "native_fallback"
	nativeProviderMessageMaxBytes  = 1 << 20
	nativeCanonicalIntakeProofV1   = "canonical_intake_v1:"
)

type nativeEvolutionSession struct {
	ID               string
	OrganizationID   string
	PhoneNumber      string
	ProfileName      string
	OwnerUserID      string
	AdvancedSettings map[string]any

	privateCollisionCaptureEnabled bool
}

type nativeEvolutionConversation struct {
	ID                             string
	LeadID                         string
	MessageLeadID                  string
	ActiveBindingID                string
	RemoteJID                      string
	RetentionClosed                bool
	LeadIsNew                      bool
	LeadResolutionQuarantineReason string
	LeadScopeCompatibilityFallback bool
	RequestedOriginRoundRobinID    string
	HistoricalBindingReplay        bool
	PrivateCollisionRoute          bool
}

type nativeEvolutionLead struct {
	ID                          string
	AssignedUserID              string
	Name                        string
	IsNew                       bool
	ScopeCompatibilityFallback  bool
	RequestedOriginRoundRobinID string
}

type nativeEvolutionStoredMessageIdentity struct {
	ID               string
	ConversationID   string
	LeadID           string
	QuarantineReason string
}

type nativeIngressRoutingSnapshot struct {
	RawSnapshot                   json.RawMessage
	State                         string
	ProviderMessageID             string
	InboxEventKey                 string
	ProcessingLane                string
	ConversationID                string
	EventLeadID                   string
	CurrentLeadID                 string
	ActiveBindingID               string
	QuarantineReason              string
	ContextKind                   string
	ContextProof                  string
	UnlinkedCapturePolicy         string
	CapturedAt                    time.Time
	ExpiredUnlinkedConversationID string
	ExpiredUnlinkedRemoteJID      string
	IntakeUnlinkedConversationID  string
	IntakeUnlinkedRemoteJID       string
	RuleID                        string
	OriginRoundRobinID            string
	ManagedMessageDistribution    bool
	ManagedProviderEventPending   bool
	ManagedProviderEventHandled   bool
	RoutingKey                    string
	BindingEligible               bool
	TargetMode                    string
	IngressSequence               int64
	ProcessingEpoch               int
	PredecessorProviderMessageID  string
	PredecessorInboxEventKey      string
	PredecessorProcessingLane     string
}

func nativeIngressRoutingSnapshotForMessage(
	payload []byte,
	session nativeEvolutionSession,
	message nativeEvolutionMessage,
) (*nativeIngressRoutingSnapshot, error) {
	decoded, err := decodeNativeEvolutionPayload(payload)
	if err != nil {
		return nil, err
	}
	ingress := mapFromAny(decoded[evolutionWebhookRoutingMetaKey])
	envelope := mapFromAny(ingress["routing_snapshot"])
	if len(envelope) == 0 {
		// A1-to-B1 compatibility only. B1 drains/quarantines active legacy rows
		// before enforcing v1 on every newly active inbox delivery.
		return nil, nil
	}
	if nativeInt64(envelope["version"]) != 1 {
		return nil, errors.New("WhatsApp ingress routing snapshot envelope is invalid")
	}
	matches := []map[string]any{}
	for _, candidate := range nativeObjectList(envelope["messages"]) {
		if strings.TrimSpace(stringFromAny(candidate["provider_message_id"])) == strings.TrimSpace(message.ProviderMessageID) {
			matches = append(matches, candidate)
		}
	}
	if len(matches) != 1 {
		return nil, errors.New("WhatsApp ingress routing snapshot provider identity is missing or ambiguous")
	}
	row := matches[0]
	if nativeInt64(row["version"]) != 1 ||
		strings.TrimSpace(stringFromAny(row["organization_id"])) != session.OrganizationID ||
		strings.TrimSpace(stringFromAny(row["session_id"])) != session.ID {
		return nil, errors.New("WhatsApp ingress routing snapshot tenant scope is invalid")
	}
	normalizeOptionalUUID := func(value any) (string, error) {
		text := strings.TrimSpace(stringFromAny(value))
		if text == "" {
			return "", nil
		}
		normalized, ok := normalizeUUID(text)
		if !ok {
			return "", errors.New("WhatsApp ingress routing snapshot contains an invalid UUID")
		}
		return normalized, nil
	}
	managedMessageDistribution, managedMessageDistributionOK := nativeBool(row["managed_message_distribution"])
	managedProviderEventPending, managedProviderEventPendingOK := nativeBool(row["managed_event_pending"])
	managedProviderEventHandled, managedProviderEventHandledOK := nativeBool(row["managed_event_handled"])
	bindingEligible, bindingEligibleOK := nativeBool(row["binding_eligible"])
	snapshot := &nativeIngressRoutingSnapshot{
		State:                        strings.TrimSpace(stringFromAny(row["state"])),
		ProviderMessageID:            strings.TrimSpace(stringFromAny(row["provider_message_id"])),
		InboxEventKey:                strings.TrimSpace(stringFromAny(row["inbox_event_key"])),
		ProcessingLane:               strings.TrimSpace(stringFromAny(row["processing_lane"])),
		QuarantineReason:             strings.TrimSpace(stringFromAny(row["quarantine_reason"])),
		ContextKind:                  strings.TrimSpace(stringFromAny(row["context_kind"])),
		ContextProof:                 strings.TrimSpace(stringFromAny(row["context_proof"])),
		UnlinkedCapturePolicy:        strings.TrimSpace(stringFromAny(row["unlinked_capture_policy"])),
		ExpiredUnlinkedRemoteJID:     strings.TrimSpace(stringFromAny(row["expired_unlinked_remote_jid"])),
		IntakeUnlinkedRemoteJID:      strings.TrimSpace(stringFromAny(row["intake_unlinked_remote_jid"])),
		ManagedMessageDistribution:   managedMessageDistribution,
		ManagedProviderEventPending:  managedProviderEventPending,
		ManagedProviderEventHandled:  managedProviderEventHandled,
		RoutingKey:                   strings.TrimSpace(stringFromAny(row["routing_key"])),
		BindingEligible:              bindingEligible,
		TargetMode:                   strings.TrimSpace(stringFromAny(row["target_mode"])),
		IngressSequence:              nativeInt64(row["ingress_sequence"]),
		ProcessingEpoch:              int(nativeInt64(row["processing_epoch"])),
		PredecessorProviderMessageID: strings.TrimSpace(stringFromAny(row["predecessor_provider_message_id"])),
		PredecessorInboxEventKey:     strings.TrimSpace(stringFromAny(row["predecessor_inbox_event_key"])),
		PredecessorProcessingLane:    strings.TrimSpace(stringFromAny(row["predecessor_processing_lane"])),
	}
	snapshot.RawSnapshot, err = json.Marshal(row)
	if err != nil {
		return nil, err
	}
	if snapshot.ConversationID, err = normalizeOptionalUUID(row["conversation_id"]); err != nil {
		return nil, err
	}
	if snapshot.ExpiredUnlinkedConversationID, err = normalizeOptionalUUID(row["expired_unlinked_conversation_id"]); err != nil {
		return nil, err
	}
	if snapshot.IntakeUnlinkedConversationID, err = normalizeOptionalUUID(row["intake_unlinked_conversation_id"]); err != nil {
		return nil, err
	}
	if capturedAt := strings.TrimSpace(stringFromAny(row["captured_at"])); capturedAt != "" {
		snapshot.CapturedAt, err = time.Parse(time.RFC3339Nano, capturedAt)
		if err != nil {
			return nil, errors.New("WhatsApp ingress routing snapshot captured_at is invalid")
		}
	}
	if snapshot.EventLeadID, err = normalizeOptionalUUID(row["event_lead_id"]); err != nil {
		return nil, err
	}
	if snapshot.CurrentLeadID, err = normalizeOptionalUUID(row["current_lead_id"]); err != nil {
		return nil, err
	}
	if snapshot.ActiveBindingID, err = normalizeOptionalUUID(row["active_binding_id"]); err != nil {
		return nil, err
	}
	if snapshot.RuleID, err = normalizeOptionalUUID(row["rule_id"]); err != nil {
		return nil, err
	}
	if snapshot.OriginRoundRobinID, err = normalizeOptionalUUID(row["origin_round_robin_id"]); err != nil {
		return nil, err
	}
	validState := map[string]bool{
		"bound": true, "lead_match": true, "unlinked": true,
		"quarantine": true, "contextual_intake": true, "provider_replay": true,
		"predecessor_inherit": true,
	}[snapshot.State]
	if !validState ||
		!nativePostFormRoutingProofValid(snapshot, message) ||
		snapshot.ProviderMessageID != strings.TrimSpace(message.ProviderMessageID) ||
		snapshot.InboxEventKey == "" ||
		(snapshot.ProcessingLane != "live" && snapshot.ProcessingLane != "backlog") ||
		snapshot.RoutingKey == "" ||
		!bindingEligibleOK ||
		(snapshot.TargetMode != "snapshot" && snapshot.TargetMode != "inherit_predecessor") ||
		snapshot.IngressSequence <= 0 ||
		!managedMessageDistributionOK ||
		!managedProviderEventPendingOK ||
		!managedProviderEventHandledOK ||
		(snapshot.ContextKind != "organic" && snapshot.ContextKind != "contextual_intake") ||
		(snapshot.UnlinkedCapturePolicy != "" && snapshot.UnlinkedCapturePolicy != "v1") ||
		((snapshot.ExpiredUnlinkedConversationID == "") != (snapshot.ExpiredUnlinkedRemoteJID == "")) ||
		((snapshot.IntakeUnlinkedConversationID == "") != (snapshot.IntakeUnlinkedRemoteJID == "")) ||
		(snapshot.IntakeUnlinkedConversationID != "" &&
			(snapshot.ExpiredUnlinkedConversationID != "" || snapshot.UnlinkedCapturePolicy != "v1" || snapshot.CapturedAt.IsZero() ||
				(snapshot.State != "lead_match" && snapshot.State != "contextual_intake") ||
				snapshot.TargetMode != "snapshot" || snapshot.ConversationID != "" ||
				snapshot.CurrentLeadID != "" || snapshot.ActiveBindingID != "" ||
				(snapshot.State == "lead_match" && snapshot.EventLeadID == "") ||
				(snapshot.State == "contextual_intake" && snapshot.ContextProof == ""))) ||
		(snapshot.ExpiredUnlinkedConversationID != "" &&
			(snapshot.UnlinkedCapturePolicy != "v1" || snapshot.CapturedAt.IsZero() ||
				(snapshot.State != "unlinked" && snapshot.State != "lead_match" && snapshot.State != "contextual_intake") ||
				snapshot.TargetMode != "snapshot" || snapshot.ConversationID != "" ||
				snapshot.CurrentLeadID != "" || snapshot.ActiveBindingID != "")) ||
		(snapshot.ActiveBindingID != "" && (snapshot.ConversationID == "" || snapshot.CurrentLeadID == "")) ||
		(snapshot.State == "quarantine" && (snapshot.QuarantineReason == "" || snapshot.EventLeadID != "")) ||
		(snapshot.State != "quarantine" && snapshot.QuarantineReason != "") ||
		((snapshot.State == "bound" || snapshot.State == "lead_match" || snapshot.State == "provider_replay") && snapshot.EventLeadID == "") ||
		(snapshot.State == "unlinked" && snapshot.EventLeadID != "") ||
		(snapshot.State == "predecessor_inherit" && snapshot.EventLeadID != "") ||
		(snapshot.ManagedMessageDistribution && (snapshot.RuleID == "" || snapshot.OriginRoundRobinID == "" || snapshot.ContextKind != "contextual_intake")) ||
		(snapshot.ManagedMessageDistribution != (snapshot.ContextProof == "managed_rule")) ||
		(snapshot.ManagedProviderEventPending && snapshot.ManagedProviderEventHandled) ||
		(snapshot.ContextKind == "contextual_intake" && snapshot.ContextProof == "") ||
		(snapshot.BindingEligible && snapshot.RoutingKey == evolutionWebhookSessionRoute) ||
		(snapshot.TargetMode == "inherit_predecessor" && (snapshot.State != "predecessor_inherit" ||
			snapshot.ContextKind != "organic" ||
			!snapshot.BindingEligible ||
			snapshot.PredecessorProviderMessageID == "" ||
			snapshot.PredecessorInboxEventKey == "" ||
			(snapshot.PredecessorProcessingLane != "live" && snapshot.PredecessorProcessingLane != "backlog"))) ||
		(snapshot.TargetMode == "snapshot" && snapshot.State == "predecessor_inherit") ||
		(snapshot.PredecessorProviderMessageID == "" &&
			(snapshot.PredecessorInboxEventKey != "" || snapshot.PredecessorProcessingLane != "")) {
		return nil, errors.New("WhatsApp ingress routing snapshot contract is invalid")
	}
	return snapshot, nil
}

func nativeEvolutionMessagesInIngressOrder(
	payload []byte,
	session nativeEvolutionSession,
	messages []nativeEvolutionMessage,
) ([]nativeEvolutionMessage, error) {
	legacyOrder := nativeEvolutionMessageProcessingOrder(messages)
	if len(legacyOrder) <= 1 {
		return legacyOrder, nil
	}
	type orderedMessage struct {
		message  nativeEvolutionMessage
		sequence int64
		index    int
	}
	ordered := make([]orderedMessage, 0, len(legacyOrder))
	seen := map[int64]struct{}{}
	sequenced := 0
	for index, message := range legacyOrder {
		snapshot, err := nativeIngressRoutingSnapshotForMessage(payload, session, message)
		if err != nil {
			return nil, err
		}
		sequence := int64(0)
		if snapshot != nil {
			sequence = snapshot.IngressSequence
			if _, exists := seen[sequence]; exists {
				return nil, errors.New("WhatsApp ingress routing snapshot sequence is ambiguous")
			}
			seen[sequence] = struct{}{}
			sequenced++
		}
		ordered = append(ordered, orderedMessage{message: message, sequence: sequence, index: index})
	}
	if sequenced == 0 {
		return legacyOrder, nil
	}
	if sequenced != len(ordered) {
		return nil, errors.New("WhatsApp ingress routing snapshot batch is incomplete")
	}
	sort.SliceStable(ordered, func(left, right int) bool {
		if ordered[left].sequence == ordered[right].sequence {
			return ordered[left].index < ordered[right].index
		}
		return ordered[left].sequence < ordered[right].sequence
	})
	result := make([]nativeEvolutionMessage, 0, len(ordered))
	for _, entry := range ordered {
		result = append(result, entry.message)
	}
	return result, nil
}

const nativeLegacyNonManagedRecoveryQuery = `
	/* whatsapp-lock-order:native-legacy-recovery */
	with target_identity as materialized (
	  select message.id, message.conversation_id
	  from public.whatsapp_messages as message
	  where message.organization_id = $1::uuid
	    and message.session_id = $2::uuid
	    and (
	      message.provider_message_id = $3
	      or (message.provider_message_id is null and message.message_id = $3)
	    )
	    and coalesce(message.from_me, false) = false
	    and lower(coalesce(message.direction, 'inbound')) <> 'outbound'
	  order by message.created_at, message.id
	  limit 1
	), locked_conversation as materialized (
	  select conversation.id
	  from target_identity as target
	  join public.whatsapp_conversations as conversation
	    on conversation.id = target.conversation_id
	  where conversation.organization_id = $1::uuid
	    and conversation.session_id = $2::uuid
	  for no key update of conversation
	)
	select
	  message.id::text,
	  message.conversation_id::text,
	  coalesce(message.lead_id::text, ''),
	  coalesce(conversation.lead_id::text, ''),
	  conversation.remote_jid,
	  coalesce(message.provider_message_id, message.message_id, ''),
	  coalesce(message.content, ''),
	  coalesce(message.message_type, 'text'),
	  coalesce(message.sent_at, message.received_at, message.created_at),
	  coalesce(message.metadata, '{}'::jsonb)::text,
	  coalesce(lead.metadata, '{}'::jsonb)::text
	from target_identity as target
	join locked_conversation as locked
	  on locked.id = target.conversation_id
	join public.whatsapp_messages as message
	  on message.id = target.id
	 and message.conversation_id = locked.id
	join public.whatsapp_conversations as conversation
	  on conversation.id = locked.id
	 and conversation.organization_id = message.organization_id
	 and conversation.session_id = message.session_id
	left join public.leads as lead
	  on lead.organization_id = message.organization_id
	 and lead.id = message.lead_id
	where message.organization_id = $1::uuid
	  and message.session_id = $2::uuid
	  and (
	    message.provider_message_id = $3
	    or (message.provider_message_id is null and message.message_id = $3)
	  )
	  and coalesce(message.from_me, false) = false
	  and lower(coalesce(message.direction, 'inbound')) <> 'outbound'
	for update of message
`

const nativeLegacyNonManagedConversationRecoveryQuery = `
	update public.whatsapp_conversations as conversation
	set last_message = $5,
	    last_message_preview = $5,
	    last_message_at = $4::timestamptz,
	    unread_count = greatest(0, coalesce(conversation.unread_count, 0) + 1),
	    updated_at = now()
	where conversation.organization_id = $1::uuid
	  and conversation.session_id = $2::uuid
	  and conversation.id = $3::uuid
	  and conversation.lead_id = $6::uuid
	  and (conversation.last_message_at is null or conversation.last_message_at < $4::timestamptz)
`

var errNativeWebhookMessageLikeUnsupported = errors.New("native WhatsApp processor rejected an unsupported message-like event")
var errNativeEvolutionLeadPhoneAmbiguous = errors.New("native WhatsApp lead phone matches multiple leads")
var errNativeEvolutionAliasLeadAmbiguous = errors.New("native WhatsApp identity aliases match multiple leads")
var errNativeEvolutionScopedLeadMissing = errors.New("scoped WhatsApp conversation lead was not found in organization")

func normalizeEvolutionWebhookProcessorMode(value string) string {
	switch strings.ToLower(strings.TrimSpace(value)) {
	case webhookProcessorNative:
		return webhookProcessorNative
	case webhookProcessorNativeFallback, "native-fallback", "hybrid":
		return webhookProcessorNativeFallback
	default:
		// Production remains on the existing Edge processor until the operator
		// explicitly enables a session-safe backend cutover.
		return webhookProcessorEdge
	}
}

func (repo Repository) dispatchEvolutionWebhook(ctx context.Context, item pendingEvolutionWebhook) error {
	// History-sync control envelopes are not CRM messages. A provider version
	// can still emit one during reconnect even when the session subscription is
	// live-only; acknowledge it here so it cannot consume retries or reach Edge.
	if evolutionWebhookIsHistorySyncControl(item) {
		return nil
	}
	// Regra de produto (11/11/2026): recibo de visualizacao de Status nao e
	// dado do CRM. Reconhecer aqui tambem drena as barreiras ja enfileiradas
	// na inbox sem tocar em mensagens reais.
	if evolutionWebhookIsStatusBroadcastReceiptOnly(item) {
		return nil
	}
	// Drain group-only rows that predate the ingress filter without creating
	// conversations or calling Edge. Mixed historical rows are filtered before
	// either processor sees them, preserving only their direct messages.
	filteredItem, groupOnly, err := prepareEvolutionWebhookWithoutGroupMessages(item)
	if err != nil {
		return err
	}
	if groupOnly {
		return nil
	}
	item = filteredItem

	mode := evolutionWebhookProcessorModeForDelivery(
		repo.functions.webhookProcessorMode,
		repo.functions.webhookRolloutSessionIDs,
		item,
	)
	if mode == webhookProcessorEdge {
		return repo.forwardEvolutionWebhookFenced(ctx, item)
	}

	handled, err := repo.processEvolutionWebhookNative(ctx, item)
	if err != nil {
		return err
	}
	if handled {
		return nil
	}
	if mode == webhookProcessorNativeFallback {
		// Never hand an unrecognized message, reaction, receipt or campaign
		// referral to the legacy Edge implementation. A version-skewed Edge
		// could create a lead or persist a message under weaker rules. Keeping
		// the item in the durable inbox makes it retry and eventually enter the
		// DLQ without crossing that trust boundary.
		if nativeFallbackRequiresNativeHandling(item) {
			return errNativeWebhookMessageLikeUnsupported
		}
		return repo.forwardEvolutionWebhookFenced(ctx, item)
	}
	return errors.New("native WhatsApp processor does not support this event")
}

func evolutionWebhookProcessorModeForDelivery(configuredMode string, allowlist []string, item pendingEvolutionWebhook) string {
	// A cut-over session is always handled by the native processor, even when
	// one replica still has an Edge/default mode or a narrower rollout list.
	// The database epoch guard is the authority for this per-session boundary.
	if item.ProcessingEpoch == 1 {
		return webhookProcessorNative
	}
	return evolutionWebhookProcessorModeForSession(configuredMode, allowlist, item.SessionID)
}

func evolutionWebhookIsHistorySyncControl(item pendingEvolutionWebhook) bool {
	payload, err := decodeNativeEvolutionPayload(item.Payload)
	if err != nil {
		return false
	}
	if compactEvolutionWebhookControlName(nativeEvolutionEventName(payload, item.EventType)) == "historysync" {
		return true
	}
	messages := extractNativeEvolutionMessages(payload)
	if len(messages) == 0 {
		return false
	}
	for _, message := range messages {
		if !nativeEvolutionMessageIsHistorySyncControl(message) {
			return false
		}
	}
	return true
}

// nativeLeadBelongsToSessionOwnerQuery limita a promocao de visibilidade ao
// card do dono da conexao: o lead precisa estar atribuido ao dono da sessao,
// ou a um usuario que recebeu este numero compartilhado com envio. Sem isso,
// uma conexao recem-criada por outra pessoa vazaria mensagens para o
// historico de um card alheio (observado no teste de 11/11/2026).
var nativeLeadBelongsToSessionOwnerQuery = `
	select exists (
		select 1
		from public.leads lead
		join public.whatsapp_sessions session
		  on session.id = $3::uuid
		 and session.organization_id = $1::uuid
		where lead.organization_id = $1::uuid
		  and lead.id = $2::uuid
		  and (
		    lead.assigned_user_id = session.owner_user_id
		    or (
		      lead.assigned_user_id is not null
		      and ` + sessionGrantExistsSQL("session", "lead.assigned_user_id", true) + `
		    )
		  )
	)`

// evolutionWebhookIsStatusBroadcastReceiptOnly identifies a provider receipt
// whose every entry refers to a broadcast chat (status@broadcast): a Status
// (story) view receipt. The CRM has no target for it, so it is acknowledged
// without entering the durable inbox. Any non-broadcast entry, any extracted
// message or an undecodable payload keeps the ordinary path.
func evolutionWebhookIsStatusBroadcastReceiptOnly(item pendingEvolutionWebhook) bool {
	payload, err := decodeNativeEvolutionPayload(item.Payload)
	if err != nil {
		return false
	}
	if compactEvolutionWebhookControlName(nativeEvolutionEventName(payload, item.EventType)) != "receipt" {
		return false
	}
	if len(extractNativeEvolutionMessages(payload)) > 0 {
		return false
	}
	data := nativeFirstValue(payload, "data", "Data")
	dataMap := mapFromAny(data)
	candidates := []any{
		nativeFirstValue(dataMap, "statuses", "Statuses"),
		nativeFirstValue(dataMap, "status", "Status"),
		nativeFirstValue(dataMap, "receipts", "Receipts"),
		data,
	}
	sawBroadcast := false
	for _, candidate := range candidates {
		for _, entry := range nativeObjectList(candidate) {
			chat := firstNonEmpty(
				firstString(entry, "Chat", "chat", "chatId", "chat_id", "key.remoteJid", "Key.RemoteJID"),
				firstString(entry, "remoteJid", "RemoteJID", "remote_jid"),
			)
			lowerChat := strings.ToLower(normalizeRemoteAlias(chat))
			if lowerChat == "" {
				continue
			}
			if !strings.Contains(lowerChat, "@broadcast") {
				return false
			}
			sawBroadcast = true
		}
	}
	return sawBroadcast
}

// nativeEvolutionTechnicalIgnoreReason only identifies provider callbacks that
// cannot contain a customer message. Its caller must persist the reason before
// acknowledging an ignored callback; until then this classifier is deliberately
// independent from dispatch.
func nativeEvolutionTechnicalIgnoreReason(item pendingEvolutionWebhook) string {
	payload, err := decodeNativeEvolutionPayload(item.Payload)
	if err != nil {
		return ""
	}
	event := compactEvolutionWebhookControlName(nativeEvolutionEventName(payload, item.EventType))
	switch event {
	case "pairsuccess":
		if nativeEvolutionPairSuccessControl(payload, event) {
			return "pair_success_control"
		}
		return ""
	case "message", "messagesupsert", "messagesupdate":
		messages := extractNativeEvolutionMessages(payload)
		if len(messages) == 0 {
			return ""
		}
		for _, message := range messages {
			if !nativeEvolutionMessageIsEncryptedEditControl(message) || nativeEncryptedEditHasFrozenCaptureRoute(payload, message) {
				return ""
			}
		}
		return "encrypted_message_edit_undecrypted"
	case "readself", "receipt":
		if event == "receipt" && !nativeEvolutionReceiptIsReadSelf(payload) {
			return ""
		}
		// A self-read receipt may carry message IDs, but must never hide an
		// unexpected customer response if a provider changes its envelope.
		if nativePayloadHasPotentialCustomerContent(payload, 0) {
			return ""
		}
		return "readself_receipt"
	case "buttonclick":
		// An inbound click with even an opaque button ID is a customer answer.
		// Only a callback with no data or message-shaped fields is demonstrably
		// technical without inspecting a provider-specific subtype.
		if data := nativeFirstValue(payload, "data", "Data"); data != nil {
			if fields, ok := data.(map[string]any); !ok || len(fields) > 0 {
				return ""
			}
		}
		if nativePayloadHasPotentialCustomerContent(payload, 0) || nativePayloadContainsMessageLikeKey(payload, 0) {
			return ""
		}
		return "buttonclick_empty_control"
	default:
		return ""
	}
}

func nativeEvolutionReceiptIsReadSelf(payload map[string]any) bool {
	data := mapFromAny(nativeFirstValue(payload, "data", "Data"))
	states := []string{
		firstString(data, "status"), firstString(data, "Status"),
		firstString(data, "state"), firstString(data, "State"),
		firstString(data, "ack"), firstString(data, "Ack"),
		firstString(data, "type"), firstString(data, "Type"),
		firstString(payload, "state"), firstString(payload, "State"),
		firstString(payload, "status"), firstString(payload, "Status"),
	}
	seen := false
	for _, state := range states {
		if strings.TrimSpace(state) == "" {
			continue
		}
		if compactEvolutionWebhookControlName(state) != "readself" {
			return false
		}
		seen = true
	}
	return seen
}

func nativePayloadHasPotentialCustomerContent(value any, depth int) bool {
	if value == nil {
		return false
	}
	if depth > 12 {
		// Unknown deeper content is retained, never treated as proof that a
		// technical control or receipt contains no customer response.
		return true
	}
	switch typed := value.(type) {
	case map[string]any:
		for key, nested := range typed {
			normalized := compactEvolutionWebhookControlName(key)
			switch normalized {
			case "text", "body", "content", "caption", "conversation", "buttontext", "buttonid",
				"message", "imagemessage", "videomessage", "audiomessage", "documentmessage",
				"stickermessage", "reaction", "reactionmessage", "encreactionmessage", "referral":
				if nested != nil && strings.TrimSpace(stringFromAny(nested)) != "" {
					return true
				}
			}
			if nativePayloadHasPotentialCustomerContent(nested, depth+1) {
				return true
			}
		}
	case []any:
		for _, nested := range typed {
			if nativePayloadHasPotentialCustomerContent(nested, depth+1) {
				return true
			}
		}
	}
	return false
}

func prepareEvolutionWebhookWithoutGroupMessages(item pendingEvolutionWebhook) (pendingEvolutionWebhook, bool, error) {
	payload, err := decodeNativeEvolutionPayload(item.Payload)
	if err != nil {
		// Preserve the existing invalid-payload path; its processor will return
		// the canonical decode error and keep the durable retry semantics.
		return item, false, nil
	}
	messages := withoutNativeEvolutionHistorySyncControls(extractNativeEvolutionMessages(payload))
	if len(messages) == 0 {
		return item, false, nil
	}
	groupCount := 0
	for _, message := range messages {
		if message.IsGroup {
			groupCount++
		}
	}
	if groupCount == 0 {
		return item, false, nil
	}
	if groupCount == len(messages) {
		return item, true, nil
	}
	if !filterNativeEvolutionGroupMessageLists(payload) {
		return item, false, fmt.Errorf("mixed Evolution webhook contains a group message that cannot be filtered safely")
	}
	filteredPayload, err := json.Marshal(payload)
	if err != nil {
		return item, false, fmt.Errorf("filter mixed Evolution group webhook: %w", err)
	}
	filteredDecoded, err := decodeNativeEvolutionPayload(filteredPayload)
	if err != nil {
		return item, false, fmt.Errorf("verify mixed Evolution group webhook: %w", err)
	}
	remaining := withoutNativeEvolutionHistorySyncControls(extractNativeEvolutionMessages(filteredDecoded))
	if len(remaining) == 0 {
		return item, false, fmt.Errorf("mixed Evolution webhook lost its direct message while filtering groups")
	}
	for _, message := range remaining {
		if message.IsGroup {
			return item, false, fmt.Errorf("mixed Evolution webhook retained a group message after filtering")
		}
	}
	item.Payload = filteredPayload
	return item, false, nil
}

func filterNativeEvolutionGroupMessageLists(payload map[string]any) bool {
	containers := []map[string]any{payload}
	if data := mapFromAny(nativeFirstValue(payload, "data", "Data")); len(data) > 0 {
		containers = append(containers, data)
	}
	changed := false
	for _, container := range containers {
		for _, key := range []string{"messages", "Messages"} {
			values, ok := container[key].([]any)
			if !ok {
				continue
			}
			filtered := make([]any, 0, len(values))
			for _, value := range values {
				raw, ok := value.(map[string]any)
				if !ok {
					filtered = append(filtered, value)
					continue
				}
				message, ok := normalizeNativeEvolutionMessage(raw)
				if ok && message.IsGroup {
					changed = true
					continue
				}
				filtered = append(filtered, value)
			}
			container[key] = filtered
		}
	}
	return changed
}

func nativeEvolutionMessageIsHistorySyncControl(message nativeEvolutionMessage) bool {
	messageNode := nativeFirstMap(message.Raw, "message", "Message")
	if len(messageNode) == 0 {
		messageNode = message.Raw
	}
	protocol := nativeFirstMap(messageNode, "protocolMessage", "ProtocolMessage")
	protocolType := compactEvolutionWebhookControlName(firstString(
		protocol,
		"type", "Type", "protocolType", "protocol_type",
	))
	return protocolType == "historysync" || protocolType == "historysyncnotification" || protocolType == "5"
}

func withoutNativeEvolutionHistorySyncControls(messages []nativeEvolutionMessage) []nativeEvolutionMessage {
	filtered := make([]nativeEvolutionMessage, 0, len(messages))
	for _, message := range messages {
		if nativeEvolutionMessageIsHistorySyncControl(message) {
			continue
		}
		filtered = append(filtered, message)
	}
	return filtered
}

// nativeEvolutionMessageIsMediaQualityUpgrade reports the second copy WhatsApp
// sends of a photo or video (the HD version, a few seconds after the standard
// one): an "associated child" of a message that already arrived on its own.
// WhatsApp shows the two as one bubble. Stored as a message of its own, the
// child became a second bubble whose media the ordinary download cannot reach
// ("Mídia não disponível" next to the media that did arrive).
func nativeEvolutionMessageIsMediaQualityUpgrade(message nativeEvolutionMessage) bool {
	messageNode := nativeFirstMap(message.Raw, "message", "Message")
	if len(messageNode) == 0 {
		messageNode = message.Raw
	}
	child := nativeFirstMap(messageNode,
		"associatedChildMessage.message", "associatedChildMessage.Message",
		"AssociatedChildMessage.message", "AssociatedChildMessage.Message",
	)
	if len(child) == 0 {
		return false
	}
	if len(nativeFirstMap(child, "imageMessage", "ImageMessage", "videoMessage", "VideoMessage")) == 0 {
		return false
	}
	association := nativeFirstMap(messageNode,
		"messageContextInfo.messageAssociation", "messageContextInfo.MessageAssociation",
		"MessageContextInfo.messageAssociation", "MessageContextInfo.MessageAssociation",
	)
	parentID := strings.TrimSpace(firstString(association,
		"parentMessageKey.ID", "parentMessageKey.id", "ParentMessageKey.ID", "ParentMessageKey.id",
	))
	// Only a child that names another message as its parent is a second copy.
	return parentID != "" && parentID != strings.TrimSpace(message.ProviderMessageID)
}

func withoutNativeEvolutionMediaQualityUpgrades(messages []nativeEvolutionMessage) []nativeEvolutionMessage {
	filtered := make([]nativeEvolutionMessage, 0, len(messages))
	for _, message := range messages {
		if nativeEvolutionMessageIsMediaQualityUpgrade(message) {
			continue
		}
		filtered = append(filtered, message)
	}
	return filtered
}

func withoutNativeEvolutionGroupMessages(messages []nativeEvolutionMessage) []nativeEvolutionMessage {
	filtered := make([]nativeEvolutionMessage, 0, len(messages))
	for _, message := range messages {
		if message.IsGroup {
			continue
		}
		filtered = append(filtered, message)
	}
	return filtered
}

func nativeEvolutionMessageProcessingOrder(messages []nativeEvolutionMessage) []nativeEvolutionMessage {
	if len(messages) < 2 {
		return messages
	}

	ordered := make([]nativeEvolutionMessage, 0, len(messages))
	for _, message := range messages {
		if message.IsReaction || message.IsDeletion {
			continue
		}
		ordered = append(ordered, message)
	}
	for _, message := range messages {
		if !message.IsReaction && !message.IsDeletion {
			continue
		}
		ordered = append(ordered, message)
	}
	return ordered
}

func compactEvolutionWebhookControlName(value string) string {
	return strings.NewReplacer(".", "", "_", "", "-", "", " ", "").Replace(strings.ToLower(strings.TrimSpace(value)))
}

func nativeFallbackRequiresNativeHandling(item pendingEvolutionWebhook) bool {
	payload, err := decodeNativeEvolutionPayload(item.Payload)
	if err != nil {
		return true
	}
	event := nativeEvolutionEventName(payload, item.EventType)
	compactEvent := strings.NewReplacer(".", "", "_", "", "-", "", " ", "").Replace(strings.ToLower(event))
	for _, marker := range []string{"message", "reaction", "receipt", "ack", "referral", "campaign", "ctwa", "externalad"} {
		if strings.Contains(compactEvent, marker) {
			return true
		}
	}
	if nativeIsStatusEvent(event) &&
		!strings.Contains(compactEvent, "connection") &&
		!strings.Contains(compactEvent, "instance") &&
		!strings.Contains(compactEvent, "session") {
		return true
	}
	if len(extractNativeEvolutionMessages(payload)) > 0 ||
		len(extractNativeEvolutionStatuses(payload)) > 0 ||
		nativeHasCampaignSignal(payload) ||
		len(nativeCampaignReferral(payload)) > 0 {
		return true
	}
	return nativePayloadContainsMessageLikeKey(payload, 0)
}

func nativePayloadContainsMessageLikeKey(value any, depth int) bool {
	if depth > 12 || value == nil {
		return false
	}
	switch typed := value.(type) {
	case map[string]any:
		for key, nested := range typed {
			normalized := strings.NewReplacer("_", "", "-", "", ".", "", " ", "").Replace(strings.ToLower(key))
			for _, marker := range []string{"message", "reaction", "receipt", "referral", "campaign", "ctwa", "externaladreply"} {
				if strings.Contains(normalized, marker) {
					return true
				}
			}
			if nativePayloadContainsMessageLikeKey(nested, depth+1) {
				return true
			}
		}
	case []any:
		for _, nested := range typed {
			if nativePayloadContainsMessageLikeKey(nested, depth+1) {
				return true
			}
		}
	}
	return false
}

func evolutionWebhookProcessorModeForSession(configuredMode string, allowlist []string, sessionID string) string {
	if !webhookRolloutAllowsSession(allowlist, sessionID) {
		return webhookProcessorEdge
	}
	return normalizeEvolutionWebhookProcessorMode(configuredMode)
}

func (repo Repository) processEvolutionWebhookNative(ctx context.Context, item pendingEvolutionWebhook) (bool, error) {
	ctx, cancel := context.WithTimeout(ctx, nativeWebhookItemTimeout)
	defer cancel()
	if strings.TrimSpace(item.OrganizationID) == "" || strings.TrimSpace(item.SessionID) == "" {
		return false, fmt.Errorf("native webhook requires organization and session scope")
	}
	payload, err := decodeNativeEvolutionPayload(item.Payload)
	if err != nil {
		return false, err
	}
	event := nativeEvolutionEventName(payload, item.EventType)
	if err := evolutionWebhookMixedReceiptError(item); err != nil {
		return true, err
	}
	if nativeEvolutionPairSuccessControl(payload, event) {
		return true, nil
	}

	isStatusEvent := nativeIsStatusEvent(event)
	var statuses []nativeEvolutionStatus
	if isStatusEvent || compactEvolutionWebhookControlName(event) == "messagesupdate" {
		statuses = extractNativeEvolutionStatuses(payload)
	}
	if isStatusEvent || nativeEvolutionMessageUpdateIsReceipt(event, payload, statuses) {
		if len(statuses) == 0 {
			return false, nil
		}
		return true, repo.processNativeEvolutionStatuses(ctx, item, statuses)
	}

	messages := extractNativeEvolutionMessages(payload)
	if len(messages) > 0 {
		for _, message := range messages {
			if nativeEvolutionMessageIsEncryptedEditControl(message) && nativeEncryptedEditHasFrozenCaptureRoute(payload, message) {
				return false, nil
			}
		}
		messages = withoutNativeEvolutionEncryptedEditControls(messages)
		messages = withoutNativeEvolutionHistorySyncControls(messages)
		messages = withoutNativeEvolutionMediaQualityUpgrades(messages)
		messages = withoutNativeEvolutionGroupMessages(messages)
		messages = withoutNativeEvolutionPNConflicts(messages)
		messages = withoutNativeWebhookQuarantinedMessages(payload, messages)
		if len(messages) == 0 {
			return true, nil
		}
		for _, message := range messages {
			// Unsupported protocol shapes remain in the durable inbox and can
			// never fall back to Edge. Campaign referrals supported by the native
			// parser continue below under the strict Meta-only creation rules.
			if message.UnsupportedMessage {
				return false, nil
			}
			if message.IsReaction && message.ReactionTargetID == "" {
				return false, nil
			}
			if !message.IsReaction && !message.IsDeletion && !nativeIsMediaType(message.MessageType) && strings.TrimSpace(message.Content) == "" {
				return false, nil
			}
		}
		// Persist the conversation, canonical message and media job without any
		// provider I/O. The separately leased media worker applies type/size policy
		// through a bounded pool with per-session serialization.
		if err := repo.processNativeEvolutionMessages(ctx, item, messages); err != nil {
			return true, err
		}
		return true, nil
	}
	if labels, groups := nativeEvolutionAuxiliaryKinds(payload, event); labels || groups {
		return repo.processNativeEvolutionAuxiliary(ctx, item, payload, labels, groups)
	}

	state, recognized := deferredEvolutionWebhookSessionState(item, payload)
	if !recognized {
		return false, nil
	}
	return true, repo.applyDeferredEvolutionWebhookSessionState(ctx, item, state)
}

func nativeEvolutionMessagesContainMedia(messages []nativeEvolutionMessage) bool {
	for index := range messages {
		if nativeIsMediaType(messages[index].MessageType) {
			return true
		}
	}
	return false
}

func (repo Repository) downloadNativeEvolutionMedia(
	ctx context.Context,
	item pendingEvolutionWebhook,
	message nativeEvolutionMessage,
	maxDecodedBytes int64,
) (recoveredWhatsAppMedia, error) {
	providerMessage, err := nativeEvolutionProviderMessage(message)
	if err != nil {
		return recoveredWhatsAppMedia{}, err
	}
	body := map[string]any{
		"message":   providerMessage,
		"messageId": message.ProviderMessageID,
	}
	payload := map[string]any{
		"session_id":      item.SessionID,
		"organization_id": item.OrganizationID,
		"body":            body,
	}

	responseLimit := evolutionMediaResponseMaxBytes(maxDecodedBytes)
	response, err := repo.functions.invokeEvolutionDirectWithResponseLimit(
		ctx,
		"message.downloadMedia",
		payload,
		responseLimit,
	)
	if err != nil {
		return recoveredWhatsAppMedia{}, err
	}
	status := nativeEvolutionResponseStatus(response)
	if !nativeEvolutionResponseOK(response) && (status == 404 || status == 405) {
		response, err = repo.functions.invokeEvolutionDirectWithResponseLimit(
			ctx,
			"message.downloadImage",
			payload,
			responseLimit,
		)
		if err != nil {
			return recoveredWhatsAppMedia{}, err
		}
	}
	if !nativeEvolutionResponseOK(response) {
		if message := providerErrorMessage(response, ""); isAuthoritativeEvolutionStatusDisconnect(message) {
			return recoveredWhatsAppMedia{}, fmt.Errorf(
				"%w: %s",
				errWhatsAppMediaProviderDisconnected,
				message,
			)
		}
		return recoveredWhatsAppMedia{}, nativeEvolutionMediaRejection(nativeEvolutionResponseStatus(response))
	}

	encoded := firstString(response,
		"data.data.base64",
		"data.base64",
		"base64",
		"data.data.data.base64",
	)
	if encoded == "" {
		return recoveredWhatsAppMedia{}, fmt.Errorf("%w: Evolution Go media recovery returned no bytes", ErrProviderFailed)
	}
	contentType := nativeDataURLMimeType(encoded)
	decoded, err := decodeFlexibleBase64Media(encoded)
	if err != nil {
		return recoveredWhatsAppMedia{}, err
	}
	if len(decoded) == 0 {
		return recoveredWhatsAppMedia{}, fmt.Errorf("%w: Evolution Go media recovery returned an empty file", ErrProviderFailed)
	}
	if len(decoded) > whatsappMediaMaxBytes {
		return recoveredWhatsAppMedia{}, fmt.Errorf("%w: arquivo acima do limite de 25MB", ErrInvalidInput)
	}

	return recoveredWhatsAppMedia{
		bytes:       decoded,
		contentType: firstNonEmpty(contentType, message.MediaMimeType, detectWhatsAppMediaMimeType(decoded), fallbackWhatsAppMediaMimeType(message.MessageType)),
		source:      "evolution_go_download",
	}, nil
}

func nativeEvolutionMediaRejection(status int64) error {
	if status == http.StatusRequestEntityTooLarge {
		return fmt.Errorf(
			"%w: %w: Evolution Go rejected media above the configured size",
			ErrProviderFailed,
			errWhatsAppMediaTooLarge,
		)
	}
	return fmt.Errorf("%w: Evolution Go media recovery failed with status %d", ErrProviderFailed, status)
}

func nativeEvolutionProviderMessage(message nativeEvolutionMessage) (map[string]any, error) {
	node := nativeFirstMap(message.Raw, "message", "Message")
	if len(node) == 0 {
		node = message.Raw
	}
	blockNames := map[string]string{
		"imagemessage":    "imageMessage",
		"videomessage":    "videoMessage",
		"audiomessage":    "audioMessage",
		"documentmessage": "documentMessage",
		"stickermessage":  "stickerMessage",
	}
	providerMessage := map[string]any{}
	for key, value := range node {
		canonical, allowed := blockNames[strings.ToLower(strings.TrimSpace(key))]
		if !allowed {
			continue
		}
		block, ok := nativeSanitizeProviderValue(value, 0)
		if !ok {
			return nil, fmt.Errorf("%w: Evolution Go media message is invalid", ErrProviderFailed)
		}
		block, ok = nativeNormalizeProviderMediaNumbers(block)
		if !ok {
			return nil, fmt.Errorf("%w: Evolution Go media message has invalid numeric metadata", ErrProviderFailed)
		}
		providerMessage[canonical] = block
		break
	}
	if len(providerMessage) == 0 {
		return nil, fmt.Errorf("%w: Evolution Go media block was not found", ErrProviderFailed)
	}
	raw, err := json.Marshal(providerMessage)
	if err != nil || len(raw) > nativeProviderMessageMaxBytes {
		return nil, fmt.Errorf("%w: Evolution Go media message exceeds the recovery limit", ErrProviderFailed)
	}
	return providerMessage, nil
}

func nativeNormalizeProviderMediaNumbers(value any) (any, bool) {
	block, ok := value.(map[string]any)
	if !ok {
		return nil, false
	}
	for _, key := range []string{"fileLength", "mediaKeyTimestamp"} {
		raw, exists := block[key]
		if !exists {
			continue
		}
		text, isText := raw.(string)
		if !isText {
			continue
		}
		parsed, err := strconv.ParseUint(strings.TrimSpace(text), 10, 64)
		if err != nil {
			return nil, false
		}
		block[key] = parsed
	}
	return block, true
}

func nativeSanitizeProviderValue(value any, depth int) (any, bool) {
	if depth > 10 {
		return nil, false
	}
	switch typed := value.(type) {
	case nil, bool, float64, int, int64:
		return typed, true
	case string:
		if len(typed) > nativeProviderMessageMaxBytes {
			return nil, false
		}
		return stripNullBytes(typed), true
	case map[string]any:
		if len(typed) > 256 {
			return nil, false
		}
		out := make(map[string]any, len(typed))
		for key, item := range typed {
			key = strings.TrimSpace(stripNullBytes(key))
			if key == "" || len(key) > 128 {
				return nil, false
			}
			clean, ok := nativeSanitizeProviderValue(item, depth+1)
			if !ok {
				return nil, false
			}
			out[key] = clean
		}
		return out, true
	case []any:
		if len(typed) > 256 {
			return nil, false
		}
		out := make([]any, 0, len(typed))
		for _, item := range typed {
			clean, ok := nativeSanitizeProviderValue(item, depth+1)
			if !ok {
				return nil, false
			}
			out = append(out, clean)
		}
		return out, true
	default:
		return nil, false
	}
}

func nativeEvolutionResponseOK(response map[string]any) bool {
	value, _ := nativeBool(response["ok"])
	return value
}

func nativeEvolutionResponseStatus(response map[string]any) int64 {
	return nativeInt64(response["status"])
}

func nativeDataURLMimeType(value string) string {
	value = strings.TrimSpace(value)
	if !strings.HasPrefix(strings.ToLower(value), "data:") {
		return ""
	}
	header, _, found := strings.Cut(value, ",")
	if !found {
		return ""
	}
	header = header[len("data:"):]
	mimeType, _, _ := strings.Cut(header, ";")
	if !strings.Contains(mimeType, "/") {
		return ""
	}
	return strings.ToLower(strings.TrimSpace(mimeType))
}

func (repo Repository) processNativeEvolutionMessages(ctx context.Context, item pendingEvolutionWebhook, messages []nativeEvolutionMessage) error {
	ctx, cancel := context.WithTimeout(ctx, nativeWebhookItemTimeout)
	defer cancel()
	tx, err := repo.beginNativeWebhookTx(ctx)
	if err != nil {
		return err
	}
	defer rollbackWebhookTx(tx)
	// A signed outbound event may repair the stored account phone. Take the
	// exclusive session lock before any conversation only for batches that can
	// perform that write; ordinary inbound batches retain a shared fence and can
	// progress independently across conversations.
	session, err := loadNativeEvolutionSessionWithLock(
		ctx,
		tx,
		item,
		nativeEvolutionMessagesMayUpdateSession(messages),
	)
	if err != nil {
		return err
	}

	allowAutomatedReply := evolutionWebhookAllowsAutomatedReply(item)
	session.privateCollisionCaptureEnabled = repo.privateCollisionCaptureEnabled
	automationIngress := automationReplyIngressState(item.Payload)
	autoReplyInputs := []autoReplyInput{}
	leadIDsToPublish := map[string]struct{}{}
	mediaQueued := false
	orderedMessages, err := nativeEvolutionMessagesInIngressOrder(item.Payload, session, messages)
	if err != nil {
		return err
	}
	for _, message := range orderedMessages {
		routingSnapshot, err := nativeIngressRoutingSnapshotForMessage(item.Payload, session, message)
		if err != nil {
			return err
		}
		if repo.legacyNativeCompatEnabled && routingSnapshot != nil && routingSnapshot.UnlinkedCapturePolicy != "" {
			return errLegacyNativeCaptureSnapshot
		}
		message = nativeMessageWithAcceptedIntakePolicy(message, routingSnapshot, nativeInboundRule{})
		if message.FromMe {
			// Some provider status endpoints expose the profile name in the field
			// historically treated as a phone. A signed outbound webhook is a
			// stronger source for the account JID and repairs that legacy value so
			// outbound reactions have a canonical actor identity.
			if phoneNumber, ok := phoneFromIdentityValue(message.SenderJID); ok && phoneNumber != session.PhoneNumber {
				if _, err := tx.Exec(ctx, `
					update public.whatsapp_sessions
					set phone_number = $3, updated_at = now()
					where organization_id = $1::uuid and id = $2::uuid
					  and provider = 'evolution_go'
				`, session.OrganizationID, session.ID, phoneNumber); err != nil {
					return err
				}
				session.PhoneNumber = phoneNumber
			}
		}
		if message.IsDeletion {
			if err := processNativeEvolutionDeletion(ctx, tx, session, message); err != nil {
				return err
			}
			continue
		}
		if message.IsReaction {
			processReaction := processNativeEvolutionReaction
			if repo.legacyNativeCompatEnabled {
				processReaction = processLegacyNativeEvolutionReaction
			}
			if err := processReaction(ctx, tx, session, message, item.CreatedAt, routingSnapshot); err != nil {
				return err
			}
			continue
		}
		if nativeIsMediaType(message.MessageType) && message.MediaStoragePath == "" {
			policy := automaticWhatsAppMediaPolicy(message.MessageType, message.MediaMimeType, message.MediaSize)
			if policy.automatic {
				message.MediaStatus = "pending"
				message.MediaError = ""
			} else {
				message.MediaStatus = "failed"
				message.MediaError = policy.errorCode
			}
		}

		if _, err := tx.Exec(ctx, `
			select pg_advisory_xact_lock(hashtextextended($1, 0))
		`, "whatsapp-native:"+session.OrganizationID+":"+firstNonEmpty(message.ContactPhone, message.ProviderMessageID)); err != nil {
			return err
		}
		rule := nativeInboundRule{}
		if routingSnapshot != nil {
			rule = nativeInboundRule{
				ID:                          routingSnapshot.RuleID,
				TargetRoundRobinID:          routingSnapshot.OriginRoundRobinID,
				ManagedMessageDistribution:  routingSnapshot.ManagedMessageDistribution,
				ManagedProviderEventPending: routingSnapshot.ManagedProviderEventPending,
				ManagedProviderEventHandled: routingSnapshot.ManagedProviderEventHandled,
				ManagedProviderEventLeadID:  routingSnapshot.EventLeadID,
				CanonicalIntakeResolved:     strings.HasPrefix(routingSnapshot.ContextProof, nativeCanonicalIntakeProofV1),
				IngressSnapshotPresent:      true,
			}
		} else {
			rule, err = findNativeInboundRule(ctx, tx, session, message)
			if err != nil {
				return err
			}
			message = nativeMessageWithAcceptedIntakePolicy(message, routingSnapshot, rule)
			if nativeCTWAIntakeEligible(message) && !rule.ManagedMessageDistribution &&
				strings.TrimSpace(rule.ManagedProviderEventLeadID) == "" {
				if nativeCTWAAdConfirmationMethod(message) == "" {
					return errors.New("click-to-WhatsApp intake is missing canonical provider proof")
				}
				propertyID, propertyErr := resolveNativeCampaignProperty(
					ctx,
					tx,
					session.OrganizationID,
					message.CampaignPropertyCode,
				)
				if propertyErr != nil {
					return propertyErr
				}
				intakeDestination, destinationErr := resolveNativeCTWAIntakeDestination(
					ctx,
					tx,
					session,
					message,
					propertyID,
				)
				if destinationErr != nil {
					return destinationErr
				}
				rule = nativeInboundRule{CanonicalIntakeResolved: true}
				if intakeDestination.RoundRobinID != nil {
					rule.TargetRoundRobinID = *intakeDestination.RoundRobinID
				}
			}
		}
		if nativeManagedProviderEventAlreadyHandled(rule) {
			if err := reconcileNativeHandledMessageTransport(ctx, tx, session, message); err != nil {
				return err
			}
			if rule.LegacyNonManagedRetry {
				if err := recoverNativeLegacyNonManagedRetry(ctx, tx, session, message, rule); err != nil {
					return err
				}
			} else if nativeCTWAIntakeEligible(message) {
				// Edge may have committed the managed ledger before a transient
				// attribution failure. A native retry repairs that metadata, while
				// tolerating older handled rows that predate attribution support.
				if err := enrichNativeManagedWhatsAppLeadEntryAttribution(
					ctx,
					tx,
					session,
					rule.ManagedProviderEventLeadID,
					message,
					true,
				); err != nil {
					return err
				}
			}
			if allowAutomatedReply && boolFromObject(session.AdvancedSettings, "ai_auto_reply_enabled") {
				recoveredInput, ok, err := recoverNativeHandledAutoReplyInput(
					ctx,
					tx,
					session,
					message.ProviderMessageID,
					rule.ManagedProviderEventLeadID,
				)
				if err != nil {
					return err
				}
				if ok {
					autoReplyInputs = append(autoReplyInputs, recoveredInput)
				}
			}
			if leadID := strings.TrimSpace(rule.ManagedProviderEventLeadID); leadID != "" {
				leadIDsToPublish[leadID] = struct{}{}
			}
			continue
		}
		storedIdentity, err := findNativeEvolutionStoredMessageIdentity(ctx, tx, session, message)
		if err != nil {
			return err
		}
		if storedIdentity.ID == "" && routingSnapshot != nil &&
			routingSnapshot.UnlinkedCapturePolicy == "v1" &&
			routingSnapshot.State == "unlinked" && routingSnapshot.ConversationID == "" {
			// The persisted ingress snapshot is the event-time authority. A first
			// message accepted over seven days ago must not create a new physical
			// conversation merely because its worker was delayed. The inbox row is
			// completed without recording content or a contact route.
			var acceptedWithinRetention bool
			if !routingSnapshot.CapturedAt.IsZero() {
				err = tx.QueryRow(ctx, `
					select $1::timestamptz > clock_timestamp() - interval '7 days'
				`, routingSnapshot.CapturedAt).Scan(&acceptedWithinRetention)
				if err != nil {
					return err
				}
			}
			if !acceptedWithinRetention {
				continue
			}
		}
		inheritedProof := nativeInheritedRoutingCaptureProof{}
		identityTx, err := tx.Begin(ctx)
		if err != nil {
			return err
		}
		conversation, err := ensureNativeEvolutionConversation(ctx, identityTx, session, message, rule, storedIdentity, routingSnapshot, &inheritedProof)
		if err != nil {
			if rollbackErr := identityTx.Rollback(ctx); rollbackErr != nil {
				return errors.Join(err, rollbackErr)
			}
			if isWhatsAppContactPNConflictError(err) {
				if err := recordNativeStoredContactPNQuarantine(ctx, tx, item, message.ProviderMessageID); err != nil {
					return err
				}
				continue
			}
			return err
		}
		if err := identityTx.Commit(ctx); err != nil {
			return err
		}
		// The routing snapshot names the card that owned this provider event.
		// Never infer consent from a later phone match or a newer card binding.
		messageLeadID := nativeEvolutionMessageLeadID(conversation)
		bindingID := ""
		if inheritedProof.Target.Ready && inheritedProof.BindingIsCurrent {
			if inheritedProof.Target.ConversationID != conversation.ID || inheritedProof.Target.LeadID != messageLeadID {
				return errors.New("WhatsApp inherited routing capture target changed after binding CAS")
			}
			bindingID, err = attendanceBindingID(ctx, tx, session.OrganizationID, conversation.ID, session.ID, messageLeadID)
			if err != nil {
				return err
			}
			if bindingID != inheritedProof.Target.ActiveBindingID {
				return errors.New("WhatsApp inherited routing capture binding changed after binding CAS")
			}
		} else if routingSnapshot != nil && routingSnapshot.ActiveBindingID != "" &&
			!nativeCTWANewCardOwnsCurrentBinding(conversation, message, routingSnapshot) {
			bindingID = routingSnapshot.ActiveBindingID
		} else if !conversation.HistoricalBindingReplay && messageLeadID != "" {
			bindingID, err = attendanceBindingID(ctx, tx, session.OrganizationID, conversation.ID, session.ID, messageLeadID)
			if err != nil {
				return err
			}
		}
		// A first lead-match snapshot has no binding ID at ingress. The binding
		// created under this conversation lock is the proof for visible capture.
		conversation.ActiveBindingID = bindingID
		ingressSequence := int64(0)
		if routingSnapshot != nil {
			ingressSequence = routingSnapshot.IngressSequence
		}
		providerOccurredAt := message.SentAt
		if message.ProviderTimestampMissing {
			providerOccurredAt = time.Time{}
		}
		if err := maybeAutoEnterCTWAAttendance(
			ctx, tx, session, conversation, message, storedIdentity,
			bindingID, item.CreatedAt, ingressSequence,
		); err != nil {
			return err
		}
		attendanceEntryID, err := eventAttendanceEntry(
			ctx, tx, session.OrganizationID, conversation.ID, session.ID,
			messageLeadID, bindingID, message.ProviderMessageID,
			providerOccurredAt, item.CreatedAt, ingressSequence,
		)
		if err != nil {
			return err
		}
		managedOutbound := false
		if message.FromMe {
			// The outbox finalizer always locks outbox before messages. Preserve that
			// order before insertNativeEvolutionMessage can lock a duplicate row.
			if err := lockNativeOutboundOutbox(ctx, tx, session, message.ProviderMessageID); err != nil {
				return err
			}
			managedOutbound, err = nativeOutboundManagedByCRM(ctx, tx, session, conversation.ID, message.ProviderMessageID)
			if err != nil {
				return err
			}
		}
		captureSnapshot := routingSnapshot
		if repo.legacyNativeCompatEnabled {
			captureSnapshot = nil
		}
		captureState := nativeEvolutionCaptureState(attendanceEntryID, conversation, message, captureSnapshot, managedOutbound)
		inheritedObservationAllowed := captureState == "suppressed" && nativeInheritedRoutingObservationAllowed(
			session, item, conversation, message, captureSnapshot, inheritedProof,
			bindingID, attendanceEntryID, managedOutbound, storedIdentity.ID != "",
		)
		if inheritedObservationAllowed {
			captureState = "observed_unattended"
		}
		if captureSnapshot != nil && captureSnapshot.State == "unlinked" &&
			captureSnapshot.UnlinkedCapturePolicy == "v1" &&
			!message.IsGroup && !nativeCTWAIntakeEligible(message) && !managedOutbound &&
			!message.ProviderTimestampMissing && !message.SentAt.IsZero() &&
			!item.CreatedAt.IsZero() && !message.SentAt.After(item.CreatedAt) {
			// The database compares the immutable inbox snapshot to any later
			// manual history link or intake retirement under the epoch lock.
			// It is the authority for delayed deliveries, not the current card.
			var historyLeadID string
			captureState, historyLeadID, err = resolveNativeUnlinkedHistoryCapture(
				ctx, tx, session, conversation.ID, message.ProviderMessageID,
				captureSnapshot.InboxEventKey,
			)
			if err != nil {
				return err
			}
			if captureState == "unlinked_ephemeral" && conversation.LeadID != "" {
				return errors.New("WhatsApp unlinked history resolver returned active lead conversation")
			}
			if captureState == "unlinked_ephemeral" || captureState == "promoted_unlinked" {
				conversation.MessageLeadID = historyLeadID
				conversation.RetentionClosed = false
				conversation.LeadResolutionQuarantineReason = ""
				conversation.HistoricalBindingReplay = historyLeadID != conversation.LeadID
			}
		} else if captureSnapshot != nil && captureSnapshot.State == "unlinked" {
			captureState = "suppressed"
		}
		if captureState == "observed_unattended" &&
			(message.ProviderTimestampMissing || message.SentAt.IsZero() ||
				item.CreatedAt.IsZero() || message.SentAt.After(item.CreatedAt)) {
			captureState = "suppressed"
		}
		leadVisibilityFallback := false
		if captureState == "suppressed" && item.ProcessingLane == evolutionWebhookLaneLive &&
			!conversation.RetentionClosed &&
			conversation.LeadResolutionQuarantineReason == "" &&
			!conversation.HistoricalBindingReplay &&
			!message.IsGroup && !nativeCTWAIntakeEligible(message) &&
			nativeEvolutionMessageLeadID(conversation) != "" {
			// Regra de produto (11/11/2026): conversa com lead nunca tem o
			// conteudo apagado. Sem atendimento, a mensagem NOVA (faixa live)
			// entra como 'captured' comum (estado aceito pelo check de
			// producao) e fica visivel a quem tem acesso ao lead. A faixa
			// backlog fica fora de proposito: os gatilhos SQL de automacao
			// disparam para 'captured', e mensagem antiga sera recuperada em
			// silencio pela etapa 2. 'observed_unattended' segue reservado
			// para a migration 20261009021248.
			//
			// Complemento (11/11/2026, teste do Andre): a promocao exige que o
			// card pertenca ao dono da conexao (ou a quem recebeu o numero
			// compartilhado com envio). Conversa numa conexao de terceiros com
			// um contato que e lead de OUTRO responsavel nao entra no
			// historico daquele card; ela segue o comportamento anterior ate a
			// caixa privada da etapa 3 existir.
			sessionOwnsLead := false
			if err := tx.QueryRow(ctx, nativeLeadBelongsToSessionOwnerQuery,
				session.OrganizationID, nativeEvolutionMessageLeadID(conversation), session.ID,
			).Scan(&sessionOwnsLead); err != nil {
				return err
			}
			if sessionOwnsLead {
				captureState = "captured"
				leadVisibilityFallback = true
			}
		}
		if (captureState == "suppressed" || captureState == "observed_unattended") && storedIdentity.ID == "" {
			inheritedBindingProven := inheritedObservationAllowed || (repo.legacyNativeCompatEnabled && nativeInheritedRoutingBindingProven(
				session, item, conversation, message, routingSnapshot, inheritedProof,
				bindingID, attendanceEntryID, managedOutbound, false,
			))
			if canCheckAutomationReplyCapture(conversation, message, routingSnapshot, inheritedBindingProven) {
				var openedByAutomation bool
				if automationIngress.Versioned {
					if automationIngress.Generation != "" && item.ProcessingLane == evolutionWebhookLaneLive {
						openedByAutomation, err = automationReplyCaptureV2(ctx, tx, session, conversation, item, message, ingressSequence)
					}
				} else if item.ProcessingLane == evolutionWebhookLaneLive {
					openedByAutomation, err = automationReplyCaptureForEvent(ctx, tx, session, conversation, item, providerOccurredAt, ingressSequence)
				}
				if err != nil {
					return err
				}
				if openedByAutomation {
					captureState = "captured"
					if automationIngress.Versioned {
						message.automationReplyInboxID = item.ID
					}
					// Capturing a reply should not opt this conversation into the AI agent.
					leadVisibilityFallback = true
				}
			}
		}
		externalOutbound := !repo.legacyNativeCompatEnabled && message.FromMe && !managedOutbound && captureState != "suppressed"
		inserted, effectiveConversationID, messageRowID, err := insertNativeEvolutionMessage(ctx, tx, session, conversation, message, captureState, attendanceEntryID, externalOutbound)
		if err != nil {
			return err
		}
		if !inserted {
			// A provider retry retains the row's original capture decision. In
			// particular, joining later must not resurrect earlier media/content.
			err = tx.QueryRow(ctx, `
				select coalesce(capture_state, 'captured')
				from public.whatsapp_messages
				where organization_id = $1::uuid
				  and session_id = $2::uuid
				  and id = $3::uuid
			`, session.OrganizationID, session.ID, messageRowID).Scan(&captureState)
			if err != nil {
				return err
			}
		}
		if message.FromMe {
			if err := reconcileNativeOutboundOutbox(ctx, tx, session, message, messageRowID); err != nil {
				return err
			}
			if managedOutbound && !message.ProviderTimestampMissing {
				if err := recordWhatsAppAutomationProviderSendTime(ctx, tx, session, effectiveConversationID,
					message.ProviderMessageID, automationIngress.Generation, message.SentAt, item.CreatedAt); err != nil {
					return err
				}
			}
			if err := tx.QueryRow(ctx, `
				select coalesce(capture_state, 'captured')
				from public.whatsapp_messages
				where organization_id = $1::uuid
				  and session_id = $2::uuid
				  and id = $3::uuid
			`, session.OrganizationID, session.ID, messageRowID).Scan(&captureState); err != nil {
				return err
			}
		}
		if nativeEvolutionMessageHasVisibleCapture(captureState) &&
			(captureState != "unlinked_ephemeral" || inserted) &&
			conversation.LeadResolutionQuarantineReason == "" {
			queued, queueErr := enqueueNativeEvolutionMediaJob(ctx, tx, session, effectiveConversationID, message, messageRowID)
			if queueErr != nil {
				return queueErr
			}
			mediaQueued = mediaQueued || queued
		}
		eventBindingIsCurrent := !conversation.HistoricalBindingReplay && !conversation.PrivateCollisionRoute &&
			nativeEvolutionMessageLeadID(conversation) == strings.TrimSpace(conversation.LeadID)
		if nativeEvolutionMessageHasVisibleCapture(captureState) && captureState != "promoted_unlinked" &&
			inserted && effectiveConversationID == conversation.ID && eventBindingIsCurrent {
			var updated bool
			updated, err = updateNativeEvolutionConversation(ctx, tx, session, conversation, message)
			if err != nil {
				return err
			}
			eventBindingIsCurrent = updated
		}
		if captureState == "observed_unattended" && inserted && eventBindingIsCurrent {
			if leadID := nativeEvolutionMessageLeadID(conversation); leadID != "" {
				leadIDsToPublish[leadID] = struct{}{}
			}
		}
		if !message.FromMe && !message.IsGroup {
			applyInboundEffects := inserted || rule.ManagedProviderEventPending
			// A historical/CAS-losing provider event may persist its immutable
			// message under the original card, but it must never repeat lead-entry,
			// distribution, unread/preview, automation or other current-binding
			// effects after a newer accepted intent (or a manual relink) won.
			if applyInboundEffects && eventBindingIsCurrent && conversation.LeadResolutionQuarantineReason == "" &&
				captureState != "unlinked_ephemeral" && captureState != "promoted_unlinked" &&
				captureState != "observed_unattended" {
				// The managed intake RPC still receives the text for keyword
				// matching/fingerprint. Its attendance wrapper prevents the text
				// from entering lead.message and downstream webhook snapshots.
				if err := applyNativeInboundBusinessEffects(ctx, tx, session, conversation, message, messageRowID, rule, captureState == "suppressed"); err != nil {
					return err
				}
				if leadID := nativeEvolutionMessageLeadID(conversation); leadID != "" {
					leadIDsToPublish[leadID] = struct{}{}
				}
			}
			if captureState == "captured" && !leadVisibilityFallback && allowAutomatedReply && applyInboundEffects && eventBindingIsCurrent && conversation.LeadResolutionQuarantineReason == "" && nativeEvolutionMessageLeadID(conversation) != "" && boolFromObject(session.AdvancedSettings, "ai_auto_reply_enabled") && strings.TrimSpace(message.Content) != "" {
				autoReplyInputs = append(autoReplyInputs, autoReplyInput{
					OrganizationID: session.OrganizationID,
					SessionID:      session.ID,
					ConversationID: conversation.ID,
					MessageID:      messageRowID,
					ExpectedLeadID: nativeEvolutionMessageLeadID(conversation),
					Text:           message.Content,
				})
			}
		}
		if captureState == "suppressed" {
			if conversation.PrivateCollisionRoute {
				if err := recoverNativePrivateCollisionMessage(ctx, tx, session, item, conversation, message, messageRowID, routingSnapshot); err != nil {
					return err
				}
				captureState = "unlinked_ephemeral"
			} else if item.ProcessingLane == evolutionWebhookLaneLive &&
				!conversation.RetentionClosed &&
				conversation.LeadResolutionQuarantineReason == "" &&
				!conversation.HistoricalBindingReplay &&
				!message.IsGroup && !message.IsReaction && !message.IsDeletion &&
				!nativeCTWAIntakeEligible(message) &&
				nativeEvolutionMessageLeadID(conversation) == "" {
				// Conversa sem lead ao vivo (regra de 12/11): aparece na caixa
				// como um WhatsApp normal. A linha ja existe suprimida; o mesmo
				// caminho silencioso da etapa 2 restaura conteudo e estado na
				// mesma transacao, sem INSERT visivel (nenhum gatilho de
				// automacao, atencao, avatar ou handoff dispara), sem tocar no
				// vinculo de lead e fora do contrato efemero de 7 dias. A
				// entrada de lead por palavra-chave/CTWA ja correu acima, no
				// fluxo padrao de mensagens suprimidas.
				recovered, recoveredTarget, err := recoverSuppressedBacklogMessage(ctx, tx, session, message, whatsappMediaRealtimePriority)
				if err != nil {
					return err
				}
				if recovered && recoveredTarget == "unlinked_ephemeral" {
					captureState = "unlinked_ephemeral"
					if !message.FromMe {
						if _, err := tx.Exec(ctx, `
							update public.whatsapp_conversations
							set unread_count = greatest(0, coalesce(unread_count, 0) + 1),
							    updated_at = now()
							where organization_id = $1::uuid and session_id = $2::uuid
							  and id = $3::uuid and lead_id is null
						`, session.OrganizationID, session.ID, conversation.ID); err != nil {
							return err
						}
					}
				}
			}
			if captureState == "suppressed" {
				if err := redactSuppressedNativeMessage(ctx, tx, session, messageRowID); err != nil {
					return err
				}
			}
		}
	}
	if automationIngress.Versioned && automationIngress.Generation != "" {
		if err := clearAutomationReplyCandidates(ctx, tx, item); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	repo.publishNativeLeadChanges(session.OrganizationID, leadIDsToPublish)
	if mediaQueued {
		wakeWhatsAppMediaWorker()
	}
	if allowAutomatedReply {
		for _, input := range autoReplyInputs {
			if _, err := repo.enqueueAutoReplyJob(ctx, input); err != nil {
				if errors.Is(err, errAutoReplyBindingStale) {
					continue
				}
				return err
			}
		}
	}
	return nil
}

func nativeEvolutionCaptureState(
	attendanceEntryID string,
	conversation nativeEvolutionConversation,
	message nativeEvolutionMessage,
	routingSnapshot *nativeIngressRoutingSnapshot,
	managedOutbound bool,
) string {
	if conversation.RetentionClosed {
		return "suppressed"
	}
	if attendanceEntryID != "" {
		return "captured"
	}
	if routingSnapshot != nil && routingSnapshot.State == "bound" &&
		routingSnapshot.TargetMode == "snapshot" &&
		nativeOrganicRoutingProofMatchesMessage(routingSnapshot, message) &&
		routingSnapshot.EventLeadID != "" &&
		routingSnapshot.EventLeadID == routingSnapshot.CurrentLeadID &&
		routingSnapshot.ActiveBindingID != "" &&
		routingSnapshot.ConversationID == conversation.ID &&
		routingSnapshot.ProviderMessageID == message.ProviderMessageID &&
		routingSnapshot.QuarantineReason == "" &&
		conversation.LeadID == routingSnapshot.EventLeadID &&
		nativeEvolutionMessageLeadID(conversation) == routingSnapshot.EventLeadID &&
		conversation.LeadResolutionQuarantineReason == "" &&
		!conversation.HistoricalBindingReplay &&
		!conversation.LeadScopeCompatibilityFallback &&
		!routingSnapshot.ManagedMessageDistribution &&
		!routingSnapshot.ManagedProviderEventPending &&
		!routingSnapshot.ManagedProviderEventHandled &&
		!message.IsGroup && !nativeCTWAIntakeEligible(message) && !managedOutbound {
		return "observed_unattended"
	}
	if routingSnapshot != nil && routingSnapshot.State == "lead_match" &&
		routingSnapshot.TargetMode == "snapshot" &&
		routingSnapshot.UnlinkedCapturePolicy == "v1" &&
		!routingSnapshot.CapturedAt.IsZero() && routingSnapshot.InboxEventKey != "" &&
		nativeOrganicRoutingProofMatchesMessage(routingSnapshot, message) &&
		routingSnapshot.EventLeadID != "" && routingSnapshot.CurrentLeadID == "" &&
		routingSnapshot.ActiveBindingID == "" && routingSnapshot.ConversationID == "" &&
		routingSnapshot.ProviderMessageID == message.ProviderMessageID &&
		routingSnapshot.QuarantineReason == "" &&
		conversation.ID != "" && conversation.ActiveBindingID != "" &&
		conversation.LeadID == routingSnapshot.EventLeadID &&
		nativeEvolutionMessageLeadID(conversation) == routingSnapshot.EventLeadID &&
		conversation.LeadResolutionQuarantineReason == "" &&
		!conversation.HistoricalBindingReplay &&
		!conversation.LeadScopeCompatibilityFallback &&
		!routingSnapshot.ManagedMessageDistribution &&
		!routingSnapshot.ManagedProviderEventPending &&
		!routingSnapshot.ManagedProviderEventHandled &&
		!message.FromMe && !message.IsGroup && !nativeCTWAIntakeEligible(message) &&
		!message.ProviderMessageIDSynthetic && !message.IsReaction && !message.IsDeletion &&
		!managedOutbound {
		return "observed_unattended"
	}
	// Only a validated organic ingress route and the conversation locked by
	// ensureNativeEvolutionConversation can establish that this event has no card.
	// A lead without attendance, an ambiguous identity or a stale binding keeps
	// the existing suppressed decision.
	if routingSnapshot == nil ||
		routingSnapshot.UnlinkedCapturePolicy != "v1" ||
		routingSnapshot.State != "unlinked" || routingSnapshot.TargetMode != "snapshot" ||
		!nativeOrganicRoutingProofMatchesMessage(routingSnapshot, message) ||
		routingSnapshot.EventLeadID != "" || routingSnapshot.CurrentLeadID != "" ||
		routingSnapshot.ActiveBindingID != "" || routingSnapshot.QuarantineReason != "" ||
		routingSnapshot.ManagedMessageDistribution || routingSnapshot.ManagedProviderEventPending ||
		routingSnapshot.ManagedProviderEventHandled ||
		routingSnapshot.ProviderMessageID != message.ProviderMessageID ||
		(routingSnapshot.ConversationID != "" && routingSnapshot.ConversationID != conversation.ID) ||
		conversation.ID == "" || conversation.LeadID != "" || conversation.MessageLeadID != "" ||
		conversation.LeadResolutionQuarantineReason != "" || conversation.HistoricalBindingReplay ||
		conversation.LeadScopeCompatibilityFallback || managedOutbound || message.IsGroup || nativeCTWAIntakeEligible(message) {
		return "suppressed"
	}
	return "unlinked_ephemeral"
}

// An inherited route has no event lead in its immutable ingress snapshot. The
// predecessor result and the row-locked binding CAS must both prove the exact
// current destination before a new message can become a lead observation.
func nativeInheritedRoutingObservationAllowed(
	session nativeEvolutionSession,
	item pendingEvolutionWebhook,
	conversation nativeEvolutionConversation,
	message nativeEvolutionMessage,
	snapshot *nativeIngressRoutingSnapshot,
	proof nativeInheritedRoutingCaptureProof,
	bindingID, attendanceEntryID string,
	managedOutbound, storedBefore bool,
) bool {
	return snapshot != nil && snapshot.UnlinkedCapturePolicy == "v1" &&
		nativeInheritedRoutingBindingProven(session, item, conversation, message, snapshot, proof,
			bindingID, attendanceEntryID, managedOutbound, storedBefore)
}

func nativeInheritedRoutingBindingProven(
	session nativeEvolutionSession,
	item pendingEvolutionWebhook,
	conversation nativeEvolutionConversation,
	message nativeEvolutionMessage,
	snapshot *nativeIngressRoutingSnapshot,
	proof nativeInheritedRoutingCaptureProof,
	bindingID, attendanceEntryID string,
	managedOutbound, storedBefore bool,
) bool {
	target := proof.Target
	return !storedBefore && attendanceEntryID == "" && !managedOutbound &&
		snapshot != nil && snapshot.State == "predecessor_inherit" &&
		snapshot.TargetMode == "inherit_predecessor" && snapshot.BindingEligible &&
		!snapshot.CapturedAt.IsZero() &&
		nativeOrganicRoutingProofMatchesMessage(snapshot, message) &&
		snapshot.QuarantineReason == "" && snapshot.RoutingKey != "" &&
		snapshot.RoutingKey != evolutionWebhookSessionRoute &&
		!snapshot.ManagedMessageDistribution && !snapshot.ManagedProviderEventPending &&
		!snapshot.ManagedProviderEventHandled &&
		session.OrganizationID != "" && session.ID != "" && item.ID != "" &&
		item.OrganizationID == session.OrganizationID && item.SessionID == session.ID &&
		snapshot.ProcessingEpoch == item.ProcessingEpoch &&
		proof.OrganizationID == session.OrganizationID && proof.SessionID == session.ID &&
		proof.InboxEventKey != "" && proof.InboxEventKey == snapshot.InboxEventKey &&
		proof.ProviderMessageID != "" && proof.ProviderMessageID == message.ProviderMessageID &&
		proof.ProviderMessageID == snapshot.ProviderMessageID &&
		proof.PredecessorProviderMessageID != "" &&
		proof.PredecessorProviderMessageID == snapshot.PredecessorProviderMessageID &&
		proof.PredecessorInboxEventKey != "" &&
		proof.PredecessorInboxEventKey == snapshot.PredecessorInboxEventKey &&
		proof.PredecessorIngressSequence > 0 &&
		proof.PredecessorIngressSequence < snapshot.IngressSequence &&
		proof.BindingIsCurrent && target.Ready && !target.Terminal && target.Reason == "" &&
		target.PredecessorProviderMessageID == proof.PredecessorProviderMessageID &&
		target.PredecessorIngressSequence == proof.PredecessorIngressSequence &&
		target.ConversationID != "" && target.LeadID != "" && target.ActiveBindingID != "" &&
		(snapshot.ConversationID == "" || snapshot.ConversationID == target.ConversationID) &&
		conversation.ID == target.ConversationID && conversation.LeadID == target.LeadID &&
		conversation.MessageLeadID == target.LeadID &&
		conversation.ActiveBindingID == target.ActiveBindingID && bindingID == target.ActiveBindingID &&
		!conversation.RetentionClosed && conversation.LeadResolutionQuarantineReason == "" &&
		!conversation.HistoricalBindingReplay && !conversation.LeadScopeCompatibilityFallback &&
		!message.IsGroup && !nativeCTWAIntakeEligible(message) && !message.IsReaction && !message.IsDeletion &&
		!message.ProviderMessageIDSynthetic && !message.ProviderTimestampMissing &&
		!message.SentAt.IsZero() && !item.CreatedAt.IsZero() && !message.SentAt.After(item.CreatedAt)
}

func nativeEvolutionMessageHasVisibleCapture(captureState string) bool {
	return captureState == "captured" || captureState == "unlinked_ephemeral" ||
		captureState == "promoted_unlinked" || captureState == "observed_unattended"
}

func resolveNativeUnlinkedHistoryCapture(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	conversationID, providerMessageID, inboxEventKey string,
) (string, string, error) {
	var captureState, leadID string
	err := tx.QueryRow(ctx, `
		select decision->>'capture_state', coalesce(decision->>'lead_id', '')
		from public.resolve_whatsapp_unlinked_history_capture(
		  $1::uuid, $2::uuid, $3::uuid, $4, $5
		) as decision
	`, session.OrganizationID, session.ID, conversationID, providerMessageID, inboxEventKey).Scan(&captureState, &leadID)
	if err != nil {
		return "", "", err
	}
	leadID = strings.TrimSpace(leadID)
	if leadID != "" {
		normalizedLeadID, valid := normalizeUUID(leadID)
		if !valid {
			return "", "", errors.New("WhatsApp unlinked history capture lead is invalid")
		}
		leadID = normalizedLeadID
	}
	if (captureState != "suppressed" && captureState != "unlinked_ephemeral" && captureState != "promoted_unlinked") ||
		(captureState == "promoted_unlinked") != (leadID != "") {
		return "", "", errors.New("WhatsApp unlinked history capture decision is invalid")
	}
	return captureState, leadID, nil
}

// A confirmed CTWA provider event can create a new card on an existing
// physical conversation. In that one case the pre-ACK snapshot's binding
// belongs to the previous card; the CAS activation above has established the
// new current binding under the same conversation lock. All other events keep
// their immutable ingress binding and must not inherit a later card.
func nativeCTWANewCardOwnsCurrentBinding(
	conversation nativeEvolutionConversation,
	message nativeEvolutionMessage,
	routingSnapshot *nativeIngressRoutingSnapshot,
) bool {
	return routingSnapshot != nil &&
		routingSnapshot.ContextKind == "contextual_intake" &&
		routingSnapshot.ProviderMessageID == message.ProviderMessageID &&
		conversation.LeadIsNew &&
		!conversation.HistoricalBindingReplay &&
		!conversation.LeadScopeCompatibilityFallback &&
		conversation.LeadResolutionQuarantineReason == "" &&
		conversation.LeadID != "" &&
		conversation.MessageLeadID == conversation.LeadID &&
		nativeCTWAIntakeEligible(message) &&
		nativeCTWAAdConfirmationMethod(message) != ""
}

func evolutionWebhookAllowsAutomatedReply(item pendingEvolutionWebhook) bool {
	return strings.TrimSpace(item.ProcessingLane) == evolutionWebhookLaneLive
}

func recoverNativeLegacyNonManagedRetry(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	incoming nativeEvolutionMessage,
	rule nativeInboundRule,
) error {
	// A legacy lifecycle retry may target a message accepted before anyone
	// entered this attendance. Never rebuild a conversation preview from it.
	var captureState string
	captureErr := tx.QueryRow(ctx, `
		select coalesce(capture_state, 'captured')
		from public.whatsapp_messages
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and (provider_message_id = $3 or message_id = $3)
		order by created_at, id
		limit 1
	`, session.OrganizationID, session.ID, incoming.ProviderMessageID).Scan(&captureState)
	if captureErr != nil && !errors.Is(captureErr, pgx.ErrNoRows) {
		return captureErr
	}
	if captureState == "suppressed" {
		return nil
	}
	var messageRowID string
	var conversationID string
	var messageLeadID string
	var conversationLeadID string
	var remoteJID string
	var providerMessageID string
	var content string
	var messageType string
	var sentAt time.Time
	var messageMetadataJSON string
	var leadMetadataJSON string
	if err := tx.QueryRow(
		ctx,
		nativeLegacyNonManagedRecoveryQuery,
		session.OrganizationID,
		session.ID,
		incoming.ProviderMessageID,
	).Scan(
		&messageRowID,
		&conversationID,
		&messageLeadID,
		&conversationLeadID,
		&remoteJID,
		&providerMessageID,
		&content,
		&messageType,
		&sentAt,
		&messageMetadataJSON,
		&leadMetadataJSON,
	); err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return errors.New("legacy non-managed WhatsApp retry message was not found")
		}
		return err
	}
	if providerMessageID != strings.TrimSpace(incoming.ProviderMessageID) {
		return errors.New("legacy non-managed WhatsApp retry provider identity mismatch")
	}
	if messageLeadID == "" {
		if rule.ManagedProviderEventLeadID != "" {
			return errors.New("legacy non-managed WhatsApp retry has no immutable message lead")
		}
		// A quarantined/unbound inbound message has no business effects to
		// recover. Treat its replay as the same handled no-op recorded by the
		// managed lookup instead of retrying a permanently leadless event.
		return nil
	}
	if rule.ManagedProviderEventLeadID != "" && rule.ManagedProviderEventLeadID != messageLeadID {
		return errors.New("legacy non-managed WhatsApp retry lead mismatch")
	}

	persistedMessage := nativeEvolutionMessage{
		ProviderMessageID:          providerMessageID,
		ProviderMessageIDSynthetic: incoming.ProviderMessageIDSynthetic,
		RemoteJID:                  remoteJID,
		Content:                    content,
		MessageType:                firstNonEmpty(messageType, "text"),
		SentAt:                     sentAt.UTC(),
	}
	persistedMessage = nativeMessageWithPersistedCampaignAttribution(
		persistedMessage,
		decodeObjectJSON(messageMetadataJSON),
	)
	conversation := nativeEvolutionConversation{
		ID:                      conversationID,
		LeadID:                  conversationLeadID,
		MessageLeadID:           messageLeadID,
		RemoteJID:               remoteJID,
		HistoricalBindingReplay: conversationLeadID != messageLeadID,
	}
	leadMetadata := decodeObjectJSON(leadMetadataJSON)
	conversation.LeadIsNew = messageLeadID != "" && strings.TrimSpace(stringFromAny(
		leadMetadata["whatsapp_initial_provider_event_id"],
	)) == nativeWhatsAppProviderEventID(session, persistedMessage)

	if !conversation.HistoricalBindingReplay {
		if _, err := tx.Exec(
			ctx,
			nativeLegacyNonManagedConversationRecoveryQuery,
			session.OrganizationID,
			session.ID,
			conversation.ID,
			persistedMessage.SentAt,
			nativeEvolutionPreview(persistedMessage),
			messageLeadID,
		); err != nil {
			return err
		}
	}
	return applyNativeInboundBusinessEffects(
		ctx,
		tx,
		session,
		conversation,
		persistedMessage,
		messageRowID,
		nativeInboundRule{},
		false,
	)
}

func nativeMessageWithPersistedCampaignAttribution(
	message nativeEvolutionMessage,
	metadata map[string]any,
) nativeEvolutionMessage {
	attribution := mapFromAny(metadata["whatsapp_attribution"])
	referral := nativeMergeCampaignReferral(
		nativeNormalizePersistedCampaignReferralCandidate(mapFromAny(metadata["whatsapp_referral"])),
		nativeNormalizePersistedCampaignReferralCandidate(mapFromAny(attribution["source_referral"])),
	)
	attributionProof := map[string]any{}
	for _, key := range []string{
		"entry_point_conversion_source",
		"explicit_source_type",
		"ctwa_clid",
		"show_ad_attribution",
		"ctwa_proof_conflict",
		"ctwa_show_ad_attribution_invalid",
	} {
		if value := nativeFirstValue(attribution, key); value != nil {
			attributionProof[key] = value
		}
	}
	referral = nativeMergeCampaignReferral(
		referral,
		nativeNormalizePersistedCampaignReferralCandidate(attributionProof),
	)

	// source_type may have been inferred from ctwa_clid. Only the provider's
	// explicitly persisted source type can authorize the CTWA v2 fallback.
	message.CampaignSourceType = firstString(referral, "explicit_source_type")
	message.CampaignSourceID = firstNonEmpty(
		firstString(referral, "source_id", "sourceId", "ad_id", "adId"),
		firstString(attribution, "source_id", "ad_id"),
	)
	message.CampaignSourceURL = firstNonEmpty(
		nativeFirstHTTPURL(referral, "source_url", "sourceUrl"),
		nativeFirstHTTPURL(attribution, "source_url", "creative_link_url", "creative_destination_url"),
	)
	message.CampaignCreativeURL = firstNonEmpty(
		nativeFirstHTTPURL(referral, "image_url", "thumbnail_url"),
		nativeFirstHTTPURL(attribution, "creative_url"),
	)
	message.CampaignCreativeVideoURL = firstNonEmpty(
		nativeFirstHTTPURL(referral, "video_url"),
		nativeFirstHTTPURL(attribution, "creative_video_url"),
	)
	message.CampaignCTWAClid = firstNonEmpty(
		firstString(referral, "ctwa_clid", "ctwaClid"),
		firstString(attribution, "ctwa_clid"),
	)
	message.CampaignHeadline = firstNonEmpty(
		firstString(referral, "headline", "title", "body"),
		firstString(attribution, "campaign_name", "ad_name", "creative_name", "source_referral_title"),
	)
	message.CampaignEntryPointConversionSource = firstNonEmpty(
		firstString(referral, "entry_point_conversion_source", "entryPointConversionSource"),
		firstString(attribution, "entry_point_conversion_source"),
	)
	message.CampaignEntryPointConversionApp = firstNonEmpty(
		firstString(referral, "entry_point_conversion_app", "entryPointConversionApp"),
		firstString(attribution, "entry_point_conversion_app"),
	)
	message.CampaignConversionSource = firstNonEmpty(
		firstString(referral, "conversion_source", "conversionSource"),
		firstString(attribution, "conversion_source"),
	)
	message.CampaignSourceApp = firstNonEmpty(
		firstString(referral, "source_app", "sourceApp"),
		firstString(attribution, "source_app"),
	)
	message.CampaignShowAdAttribution, message.CampaignShowAdAttributionInvalid = nativeOptionalStrictBool(
		nativeFirstValue(referral, "show_ad_attribution", "showAdAttribution"),
	)
	message.CampaignShowAdAttributionInvalid = message.CampaignShowAdAttributionInvalid || nativeFailClosedMarker(
		nativeFirstValue(referral, "ctwa_show_ad_attribution_invalid"),
	)
	message.CampaignCTWAProofConflict = nativeFailClosedMarker(
		nativeFirstValue(referral, "ctwa_proof_conflict"),
	)
	message.CampaignPropertyCode = firstNonEmpty(
		firstString(referral, "property_code"),
		firstString(attribution, "property_code"),
	)
	message.HasCampaignSignal = len(referral) > 0 || len(attribution) > 0
	message.CTWAConfirmationMethod = nativeCTWAAdConfirmationMethod(message)
	message.IsCTWAAd = message.CTWAConfirmationMethod != ""
	return message
}

func nativeNormalizePersistedCampaignReferralCandidate(value map[string]any) map[string]any {
	if len(value) == 0 {
		return nil
	}
	normalized := make(map[string]any, len(value)+2)
	for key, item := range value {
		normalized[key] = item
	}

	proofConflict := nativeFailClosedMarker(nativeFirstValue(value, "ctwa_proof_conflict"))
	showInvalid := nativeFailClosedMarker(nativeFirstValue(value, "ctwa_show_ad_attribution_invalid"))

	explicitSourceType, explicitInvalid := nativeStrictCampaignProofText(value, "explicit_source_type")
	entryPoint, entryInvalid := nativeStrictCampaignProofText(value,
		"entry_point_conversion_source", "entryPointConversionSource", "EntryPointConversionSource",
	)
	ctwaClid, clidInvalid := nativeStrictCampaignProofText(value,
		"ctwa_clid", "ctwaClid", "CTWAClid", "click_id", "clickId",
	)
	showRaw := nativeFirstValue(value,
		"show_ad_attribution", "showAdAttribution", "ShowAdAttribution",
	)
	show, parsedShowInvalid := nativeOptionalStrictBool(showRaw)
	proofConflict = proofConflict || explicitInvalid || entryInvalid || clidInvalid
	showInvalid = showInvalid || parsedShowInvalid

	for _, key := range []string{
		"explicit_source_type",
		"entry_point_conversion_source", "entryPointConversionSource", "EntryPointConversionSource",
		"ctwa_clid", "ctwaClid", "CTWAClid", "click_id", "clickId",
		"show_ad_attribution", "showAdAttribution", "ShowAdAttribution",
		"ctwa_proof_conflict", "ctwa_show_ad_attribution_invalid",
	} {
		delete(normalized, key)
	}
	if explicitSourceType != "" {
		normalized["explicit_source_type"] = explicitSourceType
	}
	if entryPoint != "" {
		normalized["entry_point_conversion_source"] = entryPoint
	}
	if ctwaClid != "" {
		normalized["ctwa_clid"] = ctwaClid
	}
	if show != nil {
		normalized["show_ad_attribution"] = *show
	}
	if proofConflict {
		normalized["ctwa_proof_conflict"] = true
	}
	if showInvalid {
		normalized["ctwa_show_ad_attribution_invalid"] = true
	}
	if len(normalized) == 0 {
		return nil
	}
	return normalized
}

type nativeHandledAutoReplyQuerier interface {
	QueryRow(ctx context.Context, sql string, args ...any) pgx.Row
}

const nativeHandledAutoReplyInputQuery = `
	select message.conversation_id::text, message.id::text, coalesce(message.content, '')
	from public.whatsapp_messages as message
	join public.whatsapp_conversations as conversation
	  on conversation.organization_id = message.organization_id
	 and conversation.session_id = message.session_id
	 and conversation.id = message.conversation_id
	where message.organization_id = $1::uuid
	  and message.session_id = $2::uuid
	  and message.capture_state is distinct from 'suppressed'
	  and (
	    message.provider_message_id = $3
	    or (message.provider_message_id is null and message.message_id = $3)
	  )
	  and coalesce(message.from_me, false) = false
	  and lower(coalesce(message.direction, 'inbound')) <> 'outbound'
	  and message.lead_id = $4::uuid
	  and conversation.lead_id = $4::uuid
	limit 1
`

// A provider retry can arrive after the message/lifecycle transaction committed
// but before the separate auto-reply job insert succeeded. Recover only the
// already-persisted transport identity; the caller still skips every lead,
// inbound-rule, attribution and distribution effect.
func recoverNativeHandledAutoReplyInput(
	ctx context.Context,
	querier nativeHandledAutoReplyQuerier,
	session nativeEvolutionSession,
	providerMessageID string,
	leadID string,
) (autoReplyInput, bool, error) {
	providerMessageID = strings.TrimSpace(providerMessageID)
	leadID = strings.TrimSpace(leadID)
	if providerMessageID == "" || leadID == "" {
		return autoReplyInput{}, false, nil
	}

	input := autoReplyInput{
		OrganizationID: session.OrganizationID,
		SessionID:      session.ID,
		ExpectedLeadID: leadID,
	}
	err := querier.QueryRow(
		ctx,
		nativeHandledAutoReplyInputQuery,
		session.OrganizationID,
		session.ID,
		providerMessageID,
		leadID,
	).Scan(&input.ConversationID, &input.MessageID, &input.Text)
	if errors.Is(err, pgx.ErrNoRows) {
		return autoReplyInput{}, false, nil
	}
	if err != nil {
		return autoReplyInput{}, false, err
	}
	if strings.TrimSpace(input.Text) == "" {
		return autoReplyInput{}, false, nil
	}
	return input, true, nil
}

// reconcileNativeOutboundOutbox turns a late signed outbound webhook into the
// provider acknowledgement that an HTTP timeout could not prove. This is the
// safe alternative to automatically resending an outcome-unknown message.
func reconcileNativeOutboundOutbox(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	message nativeEvolutionMessage,
	messageRowID string,
) error {
	if strings.TrimSpace(message.ProviderMessageID) == "" || strings.TrimSpace(messageRowID) == "" {
		return nil
	}

	// lockNativeOutboundOutbox acquired this row after the physical conversation
	// was resolved/locked. Read the exact durable delivery projection before
	// touching either message: changing the outbox first would temporarily point
	// it at a provider-webhook row that does not yet own the client identity.
	var outboxID, clientMessageID, pendingMessageRowID, outboxConversationID string
	var outboxStatus, outboxLastError string
	err := tx.QueryRow(ctx, `
		select outbox.id::text,
		       outbox.client_message_id,
		       outbox.message_id::text,
		       outbox.conversation_id::text,
		       outbox.status,
		       coalesce(outbox.last_error, '')
		from public.whatsapp_outbox as outbox
		where outbox.organization_id = $1::uuid
		  and outbox.session_id = $2::uuid
		  and outbox.provider_message_id = $3
		for update
	`, session.OrganizationID, session.ID, message.ProviderMessageID).Scan(
		&outboxID,
		&clientMessageID,
		&pendingMessageRowID,
		&outboxConversationID,
		&outboxStatus,
		&outboxLastError,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	}
	if err != nil {
		return err
	}

	// A duplicate webhook after the atomic reconciliation is already complete.
	// No transport, card or timeline effect must be repeated.
	if (outboxStatus == "sent" || outboxStatus == "delivered" || outboxStatus == "read") &&
		pendingMessageRowID == messageRowID {
		return nil
	}
	// The row is locked above. An older worker could have persisted the unknown
	// outcome with context in last_error; require that precise classification and
	// retain the locked value in the final compare-and-set below.
	unknownDead := outboxStatus == "dead" &&
		messageDeliveryErrorCode(outboxLastError) == deliveryErrorOutcomeUnknown
	if outboxStatus != "processing" && !unknownDead {
		return fmt.Errorf(
			"%w: signed outbound webhook cannot reconcile outbox status %s",
			ErrProviderFailed,
			outboxStatus,
		)
	}

	if pendingMessageRowID != messageRowID {
		// Lock both immutable message projections in UUID order. The pending row
		// must release its partial-unique client id before that identity moves to
		// the provider row; all writes are rolled back if any causal check fails.
		messageRows, err := tx.Query(ctx, `
			select message.id::text
			from public.whatsapp_messages as message
			where message.id = any($1::uuid[])
			order by message.id
			for update
		`, []string{pendingMessageRowID, messageRowID})
		if err != nil {
			return err
		}
		lockedMessageCount := 0
		for messageRows.Next() {
			var ignoredID string
			if err := messageRows.Scan(&ignoredID); err != nil {
				messageRows.Close()
				return err
			}
			lockedMessageCount++
		}
		if err := messageRows.Err(); err != nil {
			messageRows.Close()
			return err
		}
		messageRows.Close()
		if lockedMessageCount != 2 {
			return fmt.Errorf("%w: WhatsApp webhook reconciliation message projection missing", ErrProviderFailed)
		}

		released, err := tx.Exec(ctx, `
			update public.whatsapp_messages as pending
			set client_message_id = null,
			    updated_at = now()
			where pending.id = $1::uuid
			  and pending.organization_id = $2::uuid
			  and pending.session_id = $3::uuid
			  and pending.conversation_id = $4::uuid
			  and pending.client_message_id = $5
			  and pending.lead_id is not null
			  and coalesce(pending.from_me, false) = true
			  and (
			    pending.provider_message_id = $6
			    or pending.message_id = $6
			    or pending.message_id = $5
			  )
		`, pendingMessageRowID, session.OrganizationID, session.ID, outboxConversationID,
			clientMessageID, message.ProviderMessageID)
		if err != nil {
			return err
		}
		if released.RowsAffected() != 1 {
			return fmt.Errorf("%w: WhatsApp webhook reconciliation pending identity mismatch", ErrProviderFailed)
		}

		transferred, err := tx.Exec(ctx, `
			update public.whatsapp_messages as canonical
			set client_message_id = $5,
			    sender_user_id = coalesce(canonical.sender_user_id, pending.sender_user_id),
			    sender_name = case when pending.sender_user_id is not null
			      and (canonical.sender_user_id is null or canonical.sender_user_id = pending.sender_user_id)
			      then pending.sender_name else canonical.sender_name end,
			    content = case when pending.capture_state = 'suppressed' then null else coalesce(canonical.content, pending.content) end,
			    media_url = case when pending.capture_state = 'suppressed' then null else coalesce(canonical.media_url, pending.media_url) end,
			    media_mime_type = case when pending.capture_state = 'suppressed' then null else coalesce(canonical.media_mime_type, pending.media_mime_type) end,
			    media_storage_path = case when pending.capture_state = 'suppressed' then null else coalesce(canonical.media_storage_path, pending.media_storage_path) end,
			    media_size = case when pending.capture_state = 'suppressed' then null else coalesce(canonical.media_size, pending.media_size) end,
			    metadata = case when pending.capture_state = 'suppressed' then jsonb_build_object('attendance_capture', 'suppressed_before_join') else
			      (coalesce(pending.metadata, '{}'::jsonb) || coalesce(canonical.metadata, '{}'::jsonb) ||
			      jsonb_strip_nulls(jsonb_build_object(
			        'attendance_entry_id', pending.metadata->>'attendance_entry_id',
			        'attendance_send_origin', pending.metadata->>'attendance_send_origin'
			      ))) - 'delivery_error_code' - 'delivery_failed_at' end,
			    capture_state = coalesce(pending.capture_state, canonical.capture_state),
			    provider_message_id = $6,
			    message_id = $6,
			    status = case when canonical.status in ('delivered', 'read') then canonical.status else 'sent' end,
			    sent_at = coalesce(canonical.sent_at, $7),
			    updated_at = now()
			from public.whatsapp_messages as pending
			where canonical.id = $1::uuid
			  and pending.id = $8::uuid
			  and canonical.organization_id = $2::uuid
			  and pending.organization_id = canonical.organization_id
			  and canonical.session_id = $3::uuid
			  and pending.session_id = canonical.session_id
			  and canonical.conversation_id = $4::uuid
			  and pending.conversation_id = canonical.conversation_id
			  and canonical.lead_id is not null
			  and pending.lead_id = canonical.lead_id
			  and coalesce(canonical.from_me, false) = true
			  and coalesce(pending.from_me, false) = true
			  and (canonical.client_message_id is null or canonical.client_message_id = $5)
			  and canonical.provider_message_id = $6
			  and canonical.message_id = $6
		`, messageRowID, session.OrganizationID, session.ID, outboxConversationID,
			clientMessageID, message.ProviderMessageID, message.SentAt, pendingMessageRowID)
		if err != nil {
			return err
		}
		if transferred.RowsAffected() != 1 {
			return fmt.Errorf("%w: WhatsApp webhook reconciliation canonical identity mismatch", ErrProviderFailed)
		}
	} else {
		updatedMessage, err := tx.Exec(ctx, `
			update public.whatsapp_messages as message
			set provider_message_id = $5,
			    message_id = $5,
			    status = case when message.status in ('delivered', 'read') then message.status else 'sent' end,
			    metadata = coalesce(message.metadata, '{}'::jsonb) - 'delivery_error_code' - 'delivery_failed_at',
			    sent_at = coalesce(message.sent_at, $6),
			    updated_at = now()
			where message.id = $1::uuid
			  and message.organization_id = $2::uuid
			  and message.session_id = $3::uuid
			  and message.conversation_id = $4::uuid
			  and message.lead_id is not null
			  and coalesce(message.from_me, false) = true
			  and message.client_message_id = $7
		`, messageRowID, session.OrganizationID, session.ID, outboxConversationID,
			message.ProviderMessageID, message.SentAt, clientMessageID)
		if err != nil {
			return err
		}
		if updatedMessage.RowsAffected() != 1 {
			return fmt.Errorf("%w: WhatsApp webhook reconciliation message identity mismatch", ErrProviderFailed)
		}
	}

	reconciled, err := tx.Exec(ctx, `
		update public.whatsapp_outbox as outbox
		set message_id = $4::uuid,
		    status = 'sent',
		    sent_at = coalesce(outbox.sent_at, $5),
		    failed_at = null,
		    dead_lettered_at = null,
		    locked_at = null,
		    locked_by = null,
		    last_error = null,
		    updated_at = now()
		where outbox.id = $1::uuid
		  and outbox.organization_id = $2::uuid
		  and outbox.session_id = $3::uuid
		  and outbox.conversation_id = $6::uuid
		  and outbox.message_id = $7::uuid
		  and outbox.client_message_id = $8
		  and outbox.provider_message_id = $9
		  and (
		    outbox.status = 'processing'
		    or (
		      outbox.status = 'dead'
		      and outbox.last_error = $10
		    )
		  )
	`, outboxID, session.OrganizationID, session.ID, messageRowID, message.SentAt,
		outboxConversationID, pendingMessageRowID, clientMessageID,
		message.ProviderMessageID, outboxLastError)
	if err != nil {
		return err
	}
	if reconciled.RowsAffected() != 1 {
		return fmt.Errorf("%w: WhatsApp webhook reconciliation outbox identity mismatch", ErrProviderFailed)
	}
	if err := acceptWhatsAppAutomationReplyStart(ctx, tx, session.OrganizationID, session.ID,
		outboxConversationID, outboxID, message.ProviderMessageID, ""); err != nil {
		return err
	}

	if pendingMessageRowID != messageRowID {
		deleted, err := tx.Exec(ctx, `
			delete from public.whatsapp_messages as pending
			where pending.id = $1::uuid
			  and pending.organization_id = $2::uuid
			  and pending.session_id = $3::uuid
			  and pending.conversation_id = $4::uuid
			  and pending.client_message_id is null
		`, pendingMessageRowID, session.OrganizationID, session.ID, outboxConversationID)
		if err != nil {
			return err
		}
		if deleted.RowsAffected() != 1 {
			return fmt.Errorf("%w: WhatsApp webhook reconciliation losing projection survived", ErrProviderFailed)
		}
	}
	if err := confirmHumanWhatsAppAttendance(ctx, tx, session.OrganizationID, messageRowID); err != nil {
		return err
	}

	if _, err := tx.Exec(ctx, `
		update public.leads as lead
		set last_contact_at = greatest(
		      coalesce(lead.last_contact_at, '-infinity'::timestamptz),
		      coalesce(message.sent_at, $4)
		    ),
		    first_response_at = case
		      when lead.first_response_at is null
		        or (coalesce(lead.first_response_is_automation, false)
		          and message.sender_user_id is not null
		          and coalesce(message.metadata->>'origin', '') <> 'automation')
		      then coalesce(message.sent_at, $4) else lead.first_response_at end,
		    first_response_seconds = case
		      when lead.first_response_at is null
		        or (coalesce(lead.first_response_is_automation, false)
		          and message.sender_user_id is not null
		          and coalesce(message.metadata->>'origin', '') <> 'automation')
		      then greatest(0, extract(epoch from (coalesce(message.sent_at, $4) - coalesce(
		        (select cycle.assigned_at from public.lead_assignment_cycles cycle
		         where cycle.organization_id = lead.organization_id
		           and cycle.lead_id = lead.id and cycle.ended_at is null
		         order by cycle.cycle_number desc limit 1),
		        lead.assigned_at, lead.created_at
		      )))::integer)
		      else lead.first_response_seconds end,
		    first_response_channel = case
		      when lead.first_response_at is null or coalesce(lead.first_response_is_automation, false)
		        and message.sender_user_id is not null
		        and coalesce(message.metadata->>'origin', '') <> 'automation'
		      then 'whatsapp' else lead.first_response_channel end,
		    first_response_is_automation = case
		      when lead.first_response_at is null or coalesce(lead.first_response_is_automation, false)
		        and message.sender_user_id is not null
		        and coalesce(message.metadata->>'origin', '') <> 'automation'
		      then coalesce(message.metadata->>'origin', '') = 'automation' or message.sender_user_id is null
		      else lead.first_response_is_automation end,
		    first_response_actor_user_id = case
		      when lead.first_response_at is null or coalesce(lead.first_response_is_automation, false)
		        and message.sender_user_id is not null
		        and coalesce(message.metadata->>'origin', '') <> 'automation'
		      then message.sender_user_id else lead.first_response_actor_user_id end,
		    updated_at = now()
		from public.whatsapp_messages as message
		where message.id = $1::uuid
		  and message.organization_id = $2::uuid
		  and message.session_id = $3::uuid
		  and message.capture_state is distinct from 'suppressed'
		  and message.lead_id = lead.id
		  and lead.organization_id = message.organization_id
	`, messageRowID, session.OrganizationID, session.ID, message.SentAt); err != nil {
		return err
	}

	timelineResult, err := tx.Exec(ctx, `
		update public.lead_timeline_events as timeline
		set event_type = 'whatsapp_message_sent',
		    title = 'Mensagem WhatsApp enviada',
		    metadata = (coalesce(timeline.metadata, '{}'::jsonb) - 'last_error') || jsonb_build_object(
		      'delivery_status', 'sent',
		      'message_id', $4,
		      'client_message_id', $5,
		      'message_row_id', $1::uuid
		    ),
		    event_at = coalesce(message.sent_at, $6)
		from public.whatsapp_messages as message
		where timeline.organization_id = $2::uuid
		  and timeline.metadata->>'outbox_id' = $3
		  and message.id = $1::uuid
		  and message.organization_id = timeline.organization_id
		  and message.capture_state is distinct from 'suppressed'
	`, messageRowID, session.OrganizationID, outboxID, message.ProviderMessageID, clientMessageID, message.SentAt)
	if err != nil {
		return err
	}
	if timelineResult.RowsAffected() == 0 {
		if _, err := tx.Exec(ctx, `
			insert into public.lead_timeline_events (
			  organization_id, lead_id, event_type, title, description,
			  user_id, actor_user_id, metadata, event_at
			)
			select
			  message.organization_id, message.lead_id, 'whatsapp_message_sent',
			  'Mensagem WhatsApp enviada', coalesce(nullif(message.content, ''), '[Mensagem]'),
			  message.sender_user_id, message.sender_user_id,
			  jsonb_build_object(
			    'outbox_id', $3::uuid,
			    'message_row_id', message.id,
			    'message_id', $4,
			    'client_message_id', $5,
			    'delivery_status', 'sent'
			  ),
			  coalesce(message.sent_at, $6)
			from public.whatsapp_messages as message
			where message.id = $1::uuid
			  and message.organization_id = $2::uuid
			  and message.capture_state is distinct from 'suppressed'
			  and message.lead_id is not null
		`, messageRowID, session.OrganizationID, outboxID, message.ProviderMessageID, clientMessageID, message.SentAt); err != nil {
			return err
		}
	}

	if _, err := tx.Exec(ctx, `
		update public.automation_effect_dispatches as dispatch
		set status = 'succeeded',
		    provider_id = $3,
		    error_message = null,
		    completed_at = now(),
		    response = (coalesce(dispatch.response, '{}'::jsonb) - 'last_error') || jsonb_build_object(
		      'status', 'sent',
		      'delivery_status', 'sent',
		      'provider_id', $3,
		      'message_id', $4::uuid,
		      'outbox_id', $2::uuid
		    )
		where dispatch.organization_id = $1::uuid
		  and dispatch.effect_key = $5
		  and dispatch.request->>'delivery_contract' = 'canonical_whatsapp_outbox_v1'
		  and dispatch.response->>'outbox_id' = $2
		  and dispatch.status in ('succeeded', 'failed', 'unknown')
	`, session.OrganizationID, outboxID, message.ProviderMessageID, messageRowID, clientMessageID); err != nil {
		return err
	}

	return nil
}

func lockNativeOutboundOutbox(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	providerMessageID string,
) error {
	providerMessageID = strings.TrimSpace(providerMessageID)
	if providerMessageID == "" {
		return nil
	}
	rows, err := tx.Query(ctx, `
		select id::text
		from public.whatsapp_outbox
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and (provider_message_id = $3 or client_message_id = $3)
		order by id
		for update
	`, session.OrganizationID, session.ID, providerMessageID)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var ignoredID string
		if err := rows.Scan(&ignoredID); err != nil {
			return err
		}
	}
	return rows.Err()
}

// A provider echo is an external observation only when no exact CRM/outbox
// identity exists. The caller locks matching outbox rows before this lookup.
func nativeOutboundManagedByCRM(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	conversationID string,
	providerMessageID string,
) (bool, error) {
	if strings.TrimSpace(providerMessageID) == "" {
		return false, nil
	}
	var managed bool
	err := tx.QueryRow(ctx, `
		select exists (
		  select 1 from public.whatsapp_outbox outbox
		  where outbox.organization_id = $1::uuid
		    and outbox.session_id = $2::uuid
		    and (outbox.provider_message_id = $3 or outbox.client_message_id = $3)
		) or exists (
		  select 1 from public.outbox_messages outbox
		  where outbox.organization_id = $1::uuid
		    and outbox.session_id = $2::uuid
		    and outbox.conversation_id = $4::uuid
		    and (outbox.sent_message_id = $3 or outbox.client_message_id = $3)
		) or exists (
		  select 1 from public.whatsapp_messages message
		  where message.organization_id = $1::uuid
		    and message.session_id = $2::uuid
		    and message.client_message_id is not null
		    and (message.provider_message_id = $3 or message.message_id = $3)
		)
	`, session.OrganizationID, session.ID, providerMessageID, conversationID).Scan(&managed)
	return managed, err
}

func lockNativeStatusTransportRows(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	messageIDs []string,
) error {
	messageIDs = uniqueStrings(messageIDs...)
	if len(messageIDs) == 0 {
		return nil
	}

	outboxRows, err := tx.Query(ctx, `
		select id::text
		from public.whatsapp_outbox
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and (
		    provider_message_id = any($3::text[])
		    or client_message_id = any($3::text[])
		    or exists (
		      select 1
		      from public.whatsapp_messages as message
		      where message.id = whatsapp_outbox.message_id
		        and message.organization_id = whatsapp_outbox.organization_id
		        and message.session_id = whatsapp_outbox.session_id
		        and (
		          message.message_id = any($3::text[])
		          or message.provider_message_id = any($3::text[])
		          or message.client_message_id = any($3::text[])
		        )
		    )
		  )
		order by id
		for update
	`, session.OrganizationID, session.ID, messageIDs)
	if err != nil {
		return err
	}
	for outboxRows.Next() {
		var ignoredID string
		if err := outboxRows.Scan(&ignoredID); err != nil {
			outboxRows.Close()
			return err
		}
	}
	if err := outboxRows.Err(); err != nil {
		outboxRows.Close()
		return err
	}
	outboxRows.Close()

	messageRows, err := tx.Query(ctx, `
		select id::text
		from public.whatsapp_messages
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and (
		    message_id = any($3::text[])
		    or provider_message_id = any($3::text[])
		    or client_message_id = any($3::text[])
		    or exists (
		      select 1
		      from public.whatsapp_outbox as outbox
		      where outbox.message_id = whatsapp_messages.id
		        and outbox.organization_id = whatsapp_messages.organization_id
		        and outbox.session_id = whatsapp_messages.session_id
		        and (
		          outbox.provider_message_id = any($3::text[])
		          or outbox.client_message_id = any($3::text[])
		        )
		    )
		  )
		order by id
		for update
	`, session.OrganizationID, session.ID, messageIDs)
	if err != nil {
		return err
	}
	defer messageRows.Close()
	for messageRows.Next() {
		var ignoredID string
		if err := messageRows.Scan(&ignoredID); err != nil {
			return err
		}
	}
	return messageRows.Err()
}

func loadNativeEvolutionSession(ctx context.Context, tx pgx.Tx, item pendingEvolutionWebhook) (nativeEvolutionSession, error) {
	return loadNativeEvolutionSessionWithLock(ctx, tx, item, false)
}

func loadNativeEvolutionSessionWithLock(
	ctx context.Context,
	tx pgx.Tx,
	item pendingEvolutionWebhook,
	forUpdate bool,
) (nativeEvolutionSession, error) {
	var session nativeEvolutionSession
	var advancedSettings string
	lockClause := "for share"
	if forUpdate {
		lockClause = "for update"
	}
	err := tx.QueryRow(ctx, `
		select id::text, organization_id::text, coalesce(phone_number, ''), coalesce(profile_name, ''),
		       coalesce(owner_user_id::text, ''),
		       coalesce(advanced_settings, '{}'::jsonb)::text
		from public.whatsapp_sessions
		where organization_id = $1::uuid
		  and id = $2::uuid
		  and provider = 'evolution_go'
		  and coalesce(is_active, true) = true
		  and lower(btrim(coalesce(status, ''))) not in ('deleted', 'disabled')
		`+lockClause+`
	`, item.OrganizationID, item.SessionID).Scan(
		&session.ID,
		&session.OrganizationID,
		&session.PhoneNumber,
		&session.ProfileName,
		&session.OwnerUserID,
		&advancedSettings,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nativeEvolutionSession{}, ErrSessionNotFound
	}
	if err == nil {
		session.AdvancedSettings = decodeObjectJSON(advancedSettings)
	}
	return session, err
}

func nativeEvolutionMessagesMayUpdateSession(messages []nativeEvolutionMessage) bool {
	for _, message := range messages {
		if !message.FromMe {
			continue
		}
		if _, ok := phoneFromIdentityValue(message.SenderJID); ok {
			return true
		}
	}
	return false
}

func findNativeEvolutionStoredMessageIdentity(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	message nativeEvolutionMessage,
) (nativeEvolutionStoredMessageIdentity, error) {
	rows, err := tx.Query(ctx, `
		select message.id::text,
		       message.conversation_id::text,
		       coalesce(message.lead_id::text, ''),
		       case
		         when coalesce(message.metadata, '{}'::jsonb) @>
		              '{"lead_resolution_quarantine":{"terminal":true,"retryable":false}}'::jsonb
		           then coalesce(nullif(message.metadata #>> '{lead_resolution_quarantine,reason}', ''), 'whatsapp_lead_resolution_ambiguous')
		         else ''
		       end
		from public.whatsapp_messages message
		where message.organization_id = $1::uuid
		  and message.session_id = $2::uuid
		  and (
		    message.message_id = $3
		    or message.provider_message_id = $3
		    or message.client_message_id = $3
		  )
		order by message.id
		limit 2
	`, session.OrganizationID, session.ID, message.ProviderMessageID)
	if err != nil {
		return nativeEvolutionStoredMessageIdentity{}, err
	}
	defer rows.Close()

	matches := []nativeEvolutionStoredMessageIdentity{}
	for rows.Next() {
		var match nativeEvolutionStoredMessageIdentity
		if err := rows.Scan(&match.ID, &match.ConversationID, &match.LeadID, &match.QuarantineReason); err != nil {
			return nativeEvolutionStoredMessageIdentity{}, err
		}
		matches = append(matches, match)
	}
	if err := rows.Err(); err != nil {
		return nativeEvolutionStoredMessageIdentity{}, err
	}
	if len(matches) > 1 {
		return nativeEvolutionStoredMessageIdentity{}, errors.New("WhatsApp message provider identity conflict")
	}
	if len(matches) == 0 {
		return nativeEvolutionStoredMessageIdentity{}, nil
	}
	return matches[0], nil
}

type nativeInheritedRoutingTarget struct {
	Ready                        bool   `json:"ready"`
	Terminal                     bool   `json:"terminal"`
	Reason                       string `json:"reason"`
	ConversationID               string `json:"conversation_id"`
	LeadID                       string `json:"lead_id"`
	ActiveBindingID              string `json:"active_binding_id"`
	PredecessorProviderMessageID string `json:"predecessor_provider_message_id"`
	PredecessorIngressSequence   int64  `json:"predecessor_ingress_sequence"`
}

type nativeInheritedRoutingCaptureProof struct {
	OrganizationID               string
	SessionID                    string
	InboxEventKey                string
	ProviderMessageID            string
	PredecessorProviderMessageID string
	PredecessorInboxEventKey     string
	PredecessorIngressSequence   int64
	Target                       nativeInheritedRoutingTarget
	BindingIsCurrent             bool
}

func resolveNativeInheritedRoutingTarget(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	snapshot nativeIngressRoutingSnapshot,
) (nativeInheritedRoutingTarget, error) {
	if snapshot.TargetMode != "inherit_predecessor" {
		return nativeInheritedRoutingTarget{}, errors.New("WhatsApp inherited routing target has an invalid mode")
	}
	var raw string
	if err := tx.QueryRow(ctx, `
		select public.resolve_whatsapp_webhook_inherited_routing_target(
		  $1::uuid,
		  $2::uuid,
		  $3
		)::text
	`, session.OrganizationID, session.ID, snapshot.ProviderMessageID).Scan(&raw); err != nil {
		return nativeInheritedRoutingTarget{}, err
	}
	var target nativeInheritedRoutingTarget
	if err := json.Unmarshal([]byte(raw), &target); err != nil {
		return nativeInheritedRoutingTarget{}, fmt.Errorf("decode WhatsApp inherited routing target: %w", err)
	}
	if !target.Ready {
		if !target.Terminal || strings.TrimSpace(target.Reason) == "" {
			return nativeInheritedRoutingTarget{}, errors.New("WhatsApp inherited routing target is incomplete")
		}
		return target, nil
	}
	if target.Terminal || strings.TrimSpace(target.Reason) != "" ||
		strings.TrimSpace(target.ConversationID) == "" ||
		strings.TrimSpace(target.LeadID) == "" ||
		strings.TrimSpace(target.ActiveBindingID) == "" ||
		target.PredecessorProviderMessageID != snapshot.PredecessorProviderMessageID ||
		target.PredecessorIngressSequence <= 0 ||
		target.PredecessorIngressSequence >= snapshot.IngressSequence {
		return nativeInheritedRoutingTarget{}, errors.New("WhatsApp inherited routing target is incomplete")
	}
	return target, nil
}

func ensureNativeEvolutionConversation(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	message nativeEvolutionMessage,
	rule nativeInboundRule,
	storedIdentity nativeEvolutionStoredMessageIdentity,
	routingSnapshot *nativeIngressRoutingSnapshot,
	inheritedProof *nativeInheritedRoutingCaptureProof,
) (nativeEvolutionConversation, error) {
	if message.IdentityPNConflict {
		return nativeEvolutionConversation{}, errNativeStoredContactPNConflict
	}
	if privateConversation, handled, err := ensureNativePrivateCollisionConversation(ctx, tx, session, message, storedIdentity, routingSnapshot); err != nil || handled {
		return privateConversation, err
	}
	if routingSnapshot != nil && routingSnapshot.TargetMode == "inherit_predecessor" && storedIdentity.ID == "" {
		target, err := resolveNativeInheritedRoutingTarget(ctx, tx, session, *routingSnapshot)
		if err != nil {
			return nativeEvolutionConversation{}, err
		}
		effectiveSnapshot := *routingSnapshot
		if target.Ready {
			*inheritedProof = nativeInheritedRoutingCaptureProof{
				OrganizationID: session.OrganizationID, SessionID: session.ID,
				InboxEventKey:                routingSnapshot.InboxEventKey,
				ProviderMessageID:            message.ProviderMessageID,
				PredecessorProviderMessageID: routingSnapshot.PredecessorProviderMessageID,
				PredecessorInboxEventKey:     routingSnapshot.PredecessorInboxEventKey,
				PredecessorIngressSequence:   target.PredecessorIngressSequence,
				Target:                       target,
			}
			if effectiveSnapshot.ConversationID != "" && effectiveSnapshot.ConversationID != target.ConversationID {
				return nativeEvolutionConversation{}, errors.New("WhatsApp inherited routing target conversation conflict")
			}
			effectiveSnapshot.ConversationID = target.ConversationID
			effectiveSnapshot.EventLeadID = target.LeadID
		} else {
			effectiveSnapshot.QuarantineReason = strings.TrimSpace(target.Reason)
		}
		routingSnapshot = &effectiveSnapshot
	}
	if storedIdentity.ID == "" && routingSnapshot != nil &&
		routingSnapshot.UnlinkedCapturePolicy == "v1" &&
		!routingSnapshot.CapturedAt.IsZero() &&
		routingSnapshot.TargetMode == "snapshot" &&
		routingSnapshot.CurrentLeadID == "" && routingSnapshot.ActiveBindingID == "" &&
		routingSnapshot.QuarantineReason == "" && !message.FromMe && !message.IsGroup &&
		(routingSnapshot.State == "lead_match" || routingSnapshot.State == "contextual_intake") {
		oldConversationID := routingSnapshot.IntakeUnlinkedConversationID
		oldRemoteJID := routingSnapshot.IntakeUnlinkedRemoteJID
		if oldConversationID == "" && routingSnapshot.ConversationID != "" {
			// Snapshots accepted before the intake split cutover froze the old
			// conversation ID. Read only that exact row; never discover by phone.
			oldConversationID = routingSnapshot.ConversationID
			err := tx.QueryRow(ctx, `
				select remote_jid
				from public.whatsapp_conversations
				where organization_id = $1::uuid and session_id = $2::uuid and id = $3::uuid
				for update
			`, session.OrganizationID, session.ID, oldConversationID).Scan(&oldRemoteJID)
			if err != nil {
				return nativeEvolutionConversation{}, err
			}
		}
		if oldConversationID != "" {
			if err := retireNativeUnlinkedForLeadIntake(ctx, tx, session,
				oldConversationID, oldRemoteJID, message.ProviderMessageID,
				routingSnapshot.InboxEventKey, routingSnapshot.EventLeadID); err != nil {
				return nativeEvolutionConversation{}, err
			}
			// Reuse the retired epoch's exact canonical route. A provider may
			// present the same contact through a different PN/LID alias on this
			// callback; that alias must not create a parallel physical epoch.
			providerRemoteJID := message.RemoteJID
			message.RemoteJID = oldRemoteJID
			message.RemoteAliases = uniqueStrings(append(
				[]string{providerRemoteJID}, message.RemoteAliases...,
			)...)
			// The persisted snapshot remains immutable. This event now targets a
			// new physical epoch, while the retired row keeps its owner-only past.
			routingSnapshot.ConversationID = ""
		}
	}
	if storedIdentity.ID == "" && routingSnapshot != nil && routingSnapshot.ExpiredUnlinkedConversationID != "" {
		// Only the immutable ingress snapshot may request a new physical epoch.
		// The RPC compares its frozen conversation ID and canonical JID while
		// holding the active route; a partial-index cutover is required to retire.
		if err := retireWhatsAppUnlinkedConversationEpoch(
			ctx, tx, session.OrganizationID, session.ID,
			routingSnapshot.ExpiredUnlinkedConversationID,
			routingSnapshot.ExpiredUnlinkedRemoteJID,
		); err != nil {
			return nativeEvolutionConversation{}, err
		}
	}
	aliases := uniqueStrings(append([]string{message.RemoteJID}, message.RemoteAliases...)...)
	var conversation nativeEvolutionConversation
	var err error
	if storedIdentity.ID != "" {
		err = tx.QueryRow(ctx, `
			select wc.id::text, coalesce(wc.lead_id::text, ''), wc.remote_jid,
			       (wc.retired_at is not null or (wc.unlinked_retention_v1 and wc.lead_id is null and coalesce(wc.is_group, false) = false
			        and wc.created_at <= clock_timestamp() - interval '7 days'))
			from public.whatsapp_conversations wc
			where wc.organization_id = $1::uuid
			  and wc.session_id = $2::uuid
			  and wc.id = $3::uuid
			limit 1
			for update of wc
		`, session.OrganizationID, session.ID, storedIdentity.ConversationID).Scan(
			&conversation.ID,
			&conversation.LeadID,
			&conversation.RemoteJID,
			&conversation.RetentionClosed,
		)
	} else if routingSnapshot != nil && routingSnapshot.ConversationID != "" {
		err = tx.QueryRow(ctx, `
			select wc.id::text, coalesce(wc.lead_id::text, ''), wc.remote_jid,
			       (wc.retired_at is not null or (wc.unlinked_retention_v1 and wc.lead_id is null and coalesce(wc.is_group, false) = false
			        and wc.created_at <= clock_timestamp() - interval '7 days'))
			from public.whatsapp_conversations wc
			where wc.organization_id = $1::uuid
			  and wc.session_id = $2::uuid
			  and wc.id = $3::uuid
			limit 1
			for update of wc
		`, session.OrganizationID, session.ID, routingSnapshot.ConversationID).Scan(
			&conversation.ID,
			&conversation.LeadID,
			&conversation.RemoteJID,
			&conversation.RetentionClosed,
		)
	} else if routingSnapshot != nil {
		// No physical conversation existed when ingress accepted this event.
		// Do not discover a row created later through the same phone or alias.
		err = pgx.ErrNoRows
	} else {
		err = tx.QueryRow(ctx, `
			select wc.id::text, coalesce(wc.lead_id::text, ''), wc.remote_jid,
			       (wc.retired_at is not null or (wc.unlinked_retention_v1 and wc.lead_id is null and coalesce(wc.is_group, false) = false
			        and wc.created_at <= clock_timestamp() - interval '7 days'))
			from public.whatsapp_conversations wc
			where wc.organization_id = $1::uuid
			  and wc.session_id = $2::uuid
			  and wc.retired_at is null
			  and (
			    wc.remote_jid = any($3::text[])
			    or exists (
			      select 1
			      from public.whatsapp_contact_identity_aliases alias
			      where alias.organization_id = $1::uuid
			        and alias.session_id = $2::uuid
			        and alias.alias_jid = any($3::text[])
			        and alias.canonical_jid = wc.remote_jid
			    )
			  )
			order by wc.deleted_at nulls first, (wc.remote_jid = $4) desc, wc.last_message_at desc nulls last
			limit 1
		`, session.OrganizationID, session.ID, aliases, message.RemoteJID).Scan(
			&conversation.ID,
			&conversation.LeadID,
			&conversation.RemoteJID,
			&conversation.RetentionClosed,
		)
	}
	conversationMissing := errors.Is(err, pgx.ErrNoRows)
	if err != nil && !conversationMissing {
		return nativeEvolutionConversation{}, err
	}
	if !conversationMissing && whatsAppContactPNConflict(message.RemoteJID, "+"+message.ContactPhone, conversation.RemoteJID) {
		return nativeEvolutionConversation{}, errNativeStoredContactPNConflict
	}
	if !conversationMissing {
		conflict, err := nativeStoredContactPNConflict(ctx, tx, session, message, conversation.ID)
		if err != nil {
			return nativeEvolutionConversation{}, err
		}
		if conflict {
			return nativeEvolutionConversation{}, errNativeStoredContactPNConflict
		}
	}
	if storedIdentity.ID != "" && conversationMissing {
		return nativeEvolutionConversation{}, errors.New("stored WhatsApp message conversation is missing")
	}

	lead := nativeEvolutionLead{}
	contextualBinding := false
	quarantineReason := strings.TrimSpace(storedIdentity.QuarantineReason)
	if !message.IsGroup && quarantineReason == "" {
		if routingSnapshot != nil {
			if storedIdentity.ID != "" {
				if routingSnapshot.ConversationID != "" && storedIdentity.ConversationID != routingSnapshot.ConversationID {
					return nativeEvolutionConversation{}, errors.New("stored WhatsApp message conflicts with ingress conversation provenance")
				}
				if routingSnapshot.EventLeadID != "" && storedIdentity.LeadID != "" && storedIdentity.LeadID != routingSnapshot.EventLeadID {
					return nativeEvolutionConversation{}, errors.New("stored WhatsApp message conflicts with ingress lead provenance")
				}
			}
			quarantineReason = routingSnapshot.QuarantineReason
			if routingSnapshot.EventLeadID != "" && quarantineReason == "" {
				contextualBinding = true
				lead, err = findScopedNativeEvolutionLeadByID(
					ctx,
					tx,
					session.OrganizationID,
					routingSnapshot.EventLeadID,
				)
				if errors.Is(err, errNativeEvolutionScopedLeadMissing) {
					quarantineReason = "whatsapp_ingress_snapshot_lead_deleted"
					lead = nativeEvolutionLead{}
					err = nil
				}
				if err != nil {
					return nativeEvolutionConversation{}, err
				}
			} else if routingSnapshot.ContextKind == "contextual_intake" && quarantineReason == "" {
				contextualBinding = true
				if routingSnapshot.OriginRoundRobinID != "" {
					lead, err = findScopedNativeEvolutionLeadByPhone(
						ctx,
						tx,
						session.OrganizationID,
						message,
						routingSnapshot.OriginRoundRobinID,
					)
					if isNativeEvolutionLeadPhoneAmbiguous(err) {
						quarantineReason = "whatsapp_lead_phone_ambiguous_in_intake_scope"
						lead = nativeEvolutionLead{}
						err = nil
					}
					if err != nil {
						return nativeEvolutionConversation{}, err
					}
				}
				if lead.ID == "" && quarantineReason == "" {
					lead, err = createAuthorizedNativeLead(ctx, tx, session, message, rule)
					if err != nil {
						return nativeEvolutionConversation{}, err
					}
				}
			}
		} else if rule.ManagedProviderEventPending {
			contextualBinding = true
			lead, err = findScopedNativeEvolutionLeadByID(
				ctx,
				tx,
				session.OrganizationID,
				rule.ManagedProviderEventLeadID,
			)
			if err != nil {
				return nativeEvolutionConversation{}, err
			}
		} else if !message.FromMe && nativeCTWAIntakeEligible(message) {
			contextualBinding = true
			originRoundRobinID := ""
			if rule.ManagedMessageDistribution || rule.CanonicalIntakeResolved {
				originRoundRobinID = strings.TrimSpace(rule.TargetRoundRobinID)
			}
			if originRoundRobinID != "" || !rule.CanonicalIntakeResolved {
				lead, err = findScopedNativeEvolutionLeadByPhone(
					ctx,
					tx,
					session.OrganizationID,
					message,
					originRoundRobinID,
				)
			}
			if isNativeEvolutionLeadPhoneAmbiguous(err) {
				quarantineReason = "whatsapp_lead_phone_ambiguous_in_intake_scope"
				lead = nativeEvolutionLead{}
				err = nil
			}
			if err != nil {
				return nativeEvolutionConversation{}, err
			}
			if lead.ID == "" && quarantineReason == "" {
				lead, err = createAuthorizedNativeLead(ctx, tx, session, message, rule)
				if err != nil {
					return nativeEvolutionConversation{}, err
				}
			}
		} else if nativeConversationHasAttachedLead(conversation, conversationMissing) {
			// The conversation link is already scoped by organization and session.
			// Re-load that exact lead in the same organization instead of resolving
			// the phone globally again; legacy duplicate WhatsApp-only values must
			// not block an otherwise valid established chat.
			lead, err = findScopedNativeEvolutionLeadByID(
				ctx,
				tx,
				session.OrganizationID,
				conversation.LeadID,
			)
			if err != nil {
				return nativeEvolutionConversation{}, err
			}
		} else {
			lead, err = findSingleNativeEvolutionAliasLead(ctx, tx, session, aliases)
			if errors.Is(err, errNativeEvolutionAliasLeadAmbiguous) {
				quarantineReason = "whatsapp_identity_alias_lead_ambiguous"
				lead = nativeEvolutionLead{}
				err = nil
			}
			if err != nil {
				return nativeEvolutionConversation{}, err
			}
			if lead.ID == "" && quarantineReason == "" {
				lead, err = findSingleNativeEvolutionLead(ctx, tx, session.OrganizationID, message)
				if isNativeEvolutionLeadPhoneAmbiguous(err) {
					// Preserve ordinary chat delivery without guessing which historical
					// duplicate owns the phone. The unlinked message is a terminal
					// quarantine outcome, not a retry/DLQ candidate.
					quarantineReason = "whatsapp_lead_phone_ambiguous"
					lead = nativeEvolutionLead{}
					err = nil
				}
				if err != nil {
					return nativeEvolutionConversation{}, err
				}
			}
		}
	}
	identityLead := lead
	if contextualBinding && nativeConversationHasAttachedLead(conversation, conversationMissing) {
		// Identity promotion predates multi-card bindings and must compare the
		// current conversation owner, not the new event owner. The binding RPC
		// performs the intentional switch after identity reconciliation.
		identityLead, err = findScopedNativeEvolutionLeadByID(
			ctx,
			tx,
			session.OrganizationID,
			conversation.LeadID,
		)
		if err != nil {
			return nativeEvolutionConversation{}, err
		}
	}
	if storedIdentity.ID == "" && routingSnapshot == nil && !conversation.RetentionClosed {
		conversation, conversationMissing, err = reconcileNativeEvolutionConversationIdentity(
			ctx, tx, session, message, conversation, conversationMissing, identityLead,
		)
		if err != nil {
			return nativeEvolutionConversation{}, err
		}
	}
	if !conversationMissing {
		// The legacy identity lookup above is deliberately non-locking: LID
		// reconciliation must acquire every matching conversation in canonical
		// UUID order rather than retaining an arbitrary LIMIT 1 lock. Re-lock the
		// selected row here and reject a concurrent rebind/identity change before
		// any message or binding mutation can inherit a stale snapshot.
		var locked nativeEvolutionConversation
		err = tx.QueryRow(ctx, `
			select wc.id::text, coalesce(wc.lead_id::text, ''), wc.remote_jid,
			       (wc.retired_at is not null or (wc.unlinked_retention_v1 and wc.lead_id is null and coalesce(wc.is_group, false) = false
			        and wc.created_at <= clock_timestamp() - interval '7 days'))
			from public.whatsapp_conversations wc
			where wc.organization_id = $1::uuid
			  and wc.session_id = $2::uuid
			  and wc.id = $3::uuid
			limit 1
			for update of wc
		`, session.OrganizationID, session.ID, conversation.ID).Scan(
			&locked.ID,
			&locked.LeadID,
			&locked.RemoteJID,
			&locked.RetentionClosed,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			return nativeEvolutionConversation{}, errors.New("WhatsApp conversation changed during identity reconciliation")
		}
		if err != nil {
			return nativeEvolutionConversation{}, err
		}
		if locked.LeadID != conversation.LeadID || locked.RemoteJID != conversation.RemoteJID {
			return nativeEvolutionConversation{}, errors.New("WhatsApp conversation binding changed during identity reconciliation")
		}
		conversation.ID = locked.ID
		conversation.LeadID = locked.LeadID
		conversation.RemoteJID = locked.RemoteJID
		conversation.RetentionClosed = locked.RetentionClosed
	}

	if conversationMissing {
		contactName := firstNonEmpty(message.ContactName, message.ContactPhone, message.RemoteJID)
		err = tx.QueryRow(ctx, `
			insert into public.whatsapp_conversations (
				organization_id, session_id, lead_id, assigned_user_id, remote_jid,
				contact_phone, contact_name, is_group, unread_count, metadata
			) values (
				$1::uuid, $2::uuid, null, case when exists (
				  select 1 from public.users app_user
				  join public.organization_members member
				    on member.user_id = app_user.id and member.organization_id = $1::uuid
				  where app_user.id = nullif($3, '')::uuid
				    and coalesce(app_user.is_active, false)
				    and coalesce(member.is_active, false) and member.deleted_at is null
				) then nullif($3, '')::uuid else null end, $4,
				nullif($5, ''), nullif($6, ''), $7, 0, '{"source":"evolution_go_native"}'::jsonb
			)
			on conflict (session_id, remote_jid) where retired_at is null
			do update set
				deleted_at = null,
				assigned_user_id = coalesce(whatsapp_conversations.assigned_user_id, excluded.assigned_user_id),
				contact_phone = coalesce(whatsapp_conversations.contact_phone, excluded.contact_phone),
				contact_name = case
				  when whatsapp_conversations.contact_name is null
				    or whatsapp_conversations.contact_name = ''
				    or whatsapp_conversations.contact_name = whatsapp_conversations.remote_jid
				    or whatsapp_conversations.contact_name like '%@lid'
				    or whatsapp_conversations.contact_name like '%@s.whatsapp.net'
				    or whatsapp_conversations.contact_name = coalesce(whatsapp_conversations.contact_phone, '')
				  then coalesce(nullif(excluded.contact_name, ''), whatsapp_conversations.contact_name)
				  else whatsapp_conversations.contact_name
				end,
				updated_at = now()
			where whatsapp_conversations.lead_id is not null
			   or not whatsapp_conversations.unlinked_retention_v1
			   or coalesce(whatsapp_conversations.is_group, false) = true
			   or whatsapp_conversations.created_at > clock_timestamp() - interval '7 days'
			returning id::text, coalesce(lead_id::text, ''), remote_jid
		`, session.OrganizationID, session.ID, lead.AssignedUserID, message.RemoteJID, message.ContactPhone, contactName, message.IsGroup).Scan(
			&conversation.ID, &conversation.LeadID, &conversation.RemoteJID,
		)
		if err != nil {
			return nativeEvolutionConversation{}, err
		}
	}
	bindingApplied := false
	if conversation.RetentionClosed {
		// Historical/replayed traffic may still target the old physical ID,
		// but an expired unlinked route must never become a lead or regain
		// content, unread counts, media or another active binding.
		quarantineReason = "whatsapp_unlinked_epoch_expired"
		lead = nativeEvolutionLead{}
		contextualBinding = false
	}
	if lead.ID != "" && quarantineReason == "" && (contextualBinding || conversation.LeadID == "") {
		activeLeadID, historicalReplay, err := activateNativeWhatsAppConversationLeadBinding(
			ctx,
			tx,
			session.OrganizationID,
			conversation.ID,
			lead.ID,
			message.ProviderMessageID,
			routingSnapshot,
		)
		if err != nil {
			return nativeEvolutionConversation{}, err
		}
		conversation.LeadID = activeLeadID
		conversation.MessageLeadID = lead.ID
		conversation.HistoricalBindingReplay = historicalReplay
		bindingApplied = true
		if inheritedProof.Target.Ready && !historicalReplay &&
			conversation.ID == inheritedProof.Target.ConversationID &&
			conversation.MessageLeadID == inheritedProof.Target.LeadID {
			inheritedProof.BindingIsCurrent = true
		}
	} else if routingSnapshot != nil && routingSnapshot.EventLeadID == "" && quarantineReason == "" {
		conversation.MessageLeadID = ""
		conversation.HistoricalBindingReplay = strings.TrimSpace(conversation.LeadID) != strings.TrimSpace(routingSnapshot.CurrentLeadID)
		if conversation.HistoricalBindingReplay && conversation.LeadID != "" {
			quarantineReason = "whatsapp_ingress_unlinked_after_binding_change"
		}
	} else if quarantineReason == "" {
		conversation.MessageLeadID = conversation.LeadID
	}
	if storedIdentity.ID != "" {
		if storedIdentity.ConversationID != conversation.ID {
			return nativeEvolutionConversation{}, errors.New("WhatsApp message conversation identity conflict")
		}
		storedLeadID := strings.TrimSpace(storedIdentity.LeadID)
		if bindingApplied && storedLeadID != "" && conversation.MessageLeadID != storedLeadID {
			return nativeEvolutionConversation{}, errors.New("WhatsApp message binding ledger identity conflict")
		}
		if storedLeadID != "" {
			conversation.MessageLeadID = storedLeadID
			conversation.HistoricalBindingReplay = storedLeadID != conversation.LeadID
		} else if !bindingApplied && conversation.LeadID != "" {
			// A legacy NULL event cannot inherit a card selected later through the
			// conversation's mutable active binding.
			conversation.MessageLeadID = ""
			conversation.HistoricalBindingReplay = true
			quarantineReason = "whatsapp_message_lead_unattributed"
		}
	}
	conversation.LeadResolutionQuarantineReason = quarantineReason
	conversation.LeadIsNew = lead.IsNew && conversation.MessageLeadID == lead.ID
	conversation.LeadScopeCompatibilityFallback = lead.ScopeCompatibilityFallback
	conversation.RequestedOriginRoundRobinID = lead.RequestedOriginRoundRobinID
	if rule.ManagedProviderEventPending && conversation.MessageLeadID != lead.ID {
		return nativeEvolutionConversation{}, errors.New("pending managed WhatsApp provider event lead mismatch")
	}
	if routingSnapshot != nil && routingSnapshot.State == "unlinked" &&
		routingSnapshot.UnlinkedCapturePolicy == "v1" &&
		(conversation.RetentionClosed || conversation.LeadID != "") {
		// The historical ingress route is pinned to its old epoch. It may be
		// attached by the history resolver, but cannot rewrite a newer alias.
		return conversation, nil
	}

	// Identity discovery is not a binding operation. In particular, a delayed
	// event must not overwrite an alias that the row-locked binding RPC already
	// moved to another card. The RPC remains the sole alias.lead_id writer.
	for _, alias := range aliases {
		if strings.TrimSpace(alias) == "" {
			continue
		}
		if _, err := tx.Exec(ctx, `
			insert into public.whatsapp_contact_identity_aliases (
				organization_id, session_id, alias_jid, canonical_jid, contact_phone,
				is_group, metadata
			) values (
				$1::uuid, $2::uuid, $3, $4, nullif($5, ''), $6,
				'{"source":"evolution_go_native"}'::jsonb
			)
			on conflict (organization_id, session_id, alias_jid)
			do update set
				last_seen_at = now(),
				contact_phone = coalesce(whatsapp_contact_identity_aliases.contact_phone, excluded.contact_phone)
		`, session.OrganizationID, session.ID, alias, conversation.RemoteJID, message.ContactPhone, message.IsGroup); err != nil {
			return nativeEvolutionConversation{}, err
		}
	}
	return conversation, nil
}

func retireNativeUnlinkedForLeadIntake(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	conversationID, remoteJID, providerMessageID, inboxEventKey, leadID string,
) error {
	var rawResult string
	err := tx.QueryRow(ctx, `
		select public.retire_whatsapp_unlinked_conversation_for_lead_intake(
		  $1::uuid, $2::uuid, $3::uuid, $4, $5, $6, nullif($7, '')::uuid
		)::text
	`, session.OrganizationID, session.ID, conversationID, remoteJID,
		providerMessageID, inboxEventKey, leadID).Scan(&rawResult)
	if err != nil {
		return err
	}
	var outcome struct {
		Retired        bool   `json:"retired"`
		ConversationID string `json:"conversation_id"`
		Reason         string `json:"reason"`
	}
	if err := json.Unmarshal([]byte(rawResult), &outcome); err != nil {
		return fmt.Errorf("decode WhatsApp lead intake epoch retirement: %w", err)
	}
	if !outcome.Retired || outcome.ConversationID != conversationID {
		return fmt.Errorf("%w: WhatsApp lead intake epoch retirement %s", ErrConversationBindingChanged, outcome.Reason)
	}
	return nil
}

func nativeConversationHasAttachedLead(conversation nativeEvolutionConversation, conversationMissing bool) bool {
	return !conversationMissing && strings.TrimSpace(conversation.ID) != "" && strings.TrimSpace(conversation.LeadID) != ""
}

const nativeScopedManagedPendingLeadQuery = `
	select lead.id::text, coalesce(lead.assigned_user_id::text, ''), coalesce(lead.name, '')
	from public.leads lead
	where lead.organization_id = $1::uuid
	  and lead.id = $2::uuid
	limit 1
`

func findScopedNativeEvolutionLeadByID(
	ctx context.Context,
	tx pgx.Tx,
	organizationID string,
	leadID string,
) (nativeEvolutionLead, error) {
	if strings.TrimSpace(leadID) == "" {
		return nativeEvolutionLead{}, errors.New("scoped WhatsApp conversation lead is missing")
	}
	var lead nativeEvolutionLead
	err := tx.QueryRow(ctx, nativeScopedManagedPendingLeadQuery, organizationID, leadID).Scan(
		&lead.ID,
		&lead.AssignedUserID,
		&lead.Name,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return nativeEvolutionLead{}, errNativeEvolutionScopedLeadMissing
	}
	return lead, err
}

func reconcileNativeEvolutionConversationIdentity(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	message nativeEvolutionMessage,
	current nativeEvolutionConversation,
	currentMissing bool,
	lead nativeEvolutionLead,
) (nativeEvolutionConversation, bool, error) {
	canonicalJID := strings.TrimSpace(message.RemoteJID)
	if message.IsGroup || message.ContactPhone == "" || canonicalJID == "" || isOpaqueWhatsAppJID(canonicalJID) {
		return current, currentMissing, nil
	}
	opaqueAliases := make([]string, 0, len(message.RemoteAliases))
	for _, alias := range uniqueStrings(message.RemoteAliases...) {
		if isOpaqueWhatsAppJID(alias) {
			opaqueAliases = append(opaqueAliases, alias)
		}
	}
	// Discover without retaining an arbitrary row lock. If there is neither an
	// active opaque source nor a deleted canonical route to restore, identity
	// reconciliation has nothing to mutate and the caller will lock only its
	// selected conversation.
	discoveredRows, err := tx.Query(ctx, `
		select id::text, coalesce(lead_id::text, ''), remote_jid, deleted_at is not null
		from public.whatsapp_conversations
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and retired_at is null
		  and (lead_id is not null or not unlinked_retention_v1 or coalesce(is_group, false) = true
		       or created_at > clock_timestamp() - interval '7 days')
		  and (remote_jid = $3 or remote_jid = any($4::text[]))
		order by id
	`, session.OrganizationID, session.ID, canonicalJID, opaqueAliases)
	if err != nil {
		return nativeEvolutionConversation{}, false, err
	}
	discoveredIDs := []string{}
	hasActiveSource := false
	hasDeletedTarget := false
	for discoveredRows.Next() {
		var candidate nativeEvolutionConversation
		var candidateDeleted bool
		if err := discoveredRows.Scan(&candidate.ID, &candidate.LeadID, &candidate.RemoteJID, &candidateDeleted); err != nil {
			discoveredRows.Close()
			return nativeEvolutionConversation{}, false, err
		}
		discoveredIDs = append(discoveredIDs, candidate.ID)
		if candidate.RemoteJID == canonicalJID && candidateDeleted {
			hasDeletedTarget = true
		}
		if candidate.RemoteJID != canonicalJID && !candidateDeleted {
			hasActiveSource = true
		}
	}
	if err := discoveredRows.Err(); err != nil {
		discoveredRows.Close()
		return nativeEvolutionConversation{}, false, err
	}
	discoveredRows.Close()
	if !hasActiveSource && !hasDeletedTarget {
		return current, currentMissing, nil
	}

	// Lock the discovered canonical row and opaque sources as one UUID-ordered
	// set, then re-read every predicate under those locks. Locking the target
	// first and the sources afterwards inverted the order used by lead deletion,
	// allowing target(high)->source(low) to deadlock with
	// source(low)->target(high). The initial legacy lookup is intentionally
	// non-locking so this is the first conversation lock in that path.
	rows, err := tx.Query(ctx, `
		select id::text, coalesce(lead_id::text, ''), remote_jid, deleted_at is not null
		from public.whatsapp_conversations
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and retired_at is null
		  and (lead_id is not null or not unlinked_retention_v1 or coalesce(is_group, false) = true
		       or created_at > clock_timestamp() - interval '7 days')
		  and id = any($3::uuid[])
		order by id
		for update
	`, session.OrganizationID, session.ID, discoveredIDs)
	if err != nil {
		return nativeEvolutionConversation{}, false, err
	}
	defer rows.Close()

	var target nativeEvolutionConversation
	var targetDeleted bool
	sources := []nativeEvolutionConversation{}
	for rows.Next() {
		var candidate nativeEvolutionConversation
		var candidateDeleted bool
		if err := rows.Scan(&candidate.ID, &candidate.LeadID, &candidate.RemoteJID, &candidateDeleted); err != nil {
			return nativeEvolutionConversation{}, false, err
		}
		if candidate.RemoteJID == canonicalJID {
			target = candidate
			targetDeleted = candidateDeleted
			continue
		}
		if slices.Contains(opaqueAliases, candidate.RemoteJID) && !candidateDeleted {
			sources = append(sources, candidate)
		}
	}
	if err := rows.Err(); err != nil {
		return nativeEvolutionConversation{}, false, err
	}
	targetMissing := target.ID == ""
	if len(sources) == 0 {
		if !targetMissing {
			if targetDeleted {
				if _, err := tx.Exec(ctx, `
					update public.whatsapp_conversations
					set deleted_at = null, updated_at = now()
					where organization_id = $1::uuid
					  and session_id = $2::uuid
					  and id = $3::uuid
				`, session.OrganizationID, session.ID, target.ID); err != nil {
					return nativeEvolutionConversation{}, false, err
				}
			}
			return target, false, nil
		}
		if !currentMissing && !slices.Contains(discoveredIDs, current.ID) {
			return nativeEvolutionConversation{}, false, errors.New("WhatsApp identity candidates changed during reconciliation")
		}
		return current, currentMissing, nil
	}

	if targetMissing {
		if len(sources) != 1 {
			return nativeEvolutionConversation{}, false, fmt.Errorf("%w: LID promotion found multiple source conversations", ErrInvalidInput)
		}
		target = sources[0]
		desiredLeadID, err := safeNativeMergedLeadID("", target.LeadID, lead.ID)
		if err != nil {
			return nativeEvolutionConversation{}, false, err
		}
		if err := validateNativeConversationLeadShape(ctx, tx, session, target.ID, desiredLeadID); err != nil {
			return nativeEvolutionConversation{}, false, err
		}
		if _, err := tx.Exec(ctx, `
			update public.whatsapp_conversations
			set remote_jid = $4,
			    contact_phone = coalesce(nullif($5, ''), contact_phone),
			    contact_name = case
			      when contact_name is null or contact_name = '' or contact_name = remote_jid
			        or contact_name like '%@lid' or contact_name like '%@s.whatsapp.net'
			        or contact_name = coalesce(contact_phone, '')
			      then coalesce(nullif($6, ''), nullif($5, ''), contact_name)
			      else contact_name
			    end,
			    assigned_user_id = coalesce(assigned_user_id, case when exists (
			      select 1 from public.users app_user
			      join public.organization_members member
			        on member.user_id = app_user.id and member.organization_id = $1::uuid
			      where app_user.id = nullif($7, '')::uuid
			        and coalesce(app_user.is_active, false)
			        and coalesce(member.is_active, false) and member.deleted_at is null
			    ) then nullif($7, '')::uuid else null end),
			    deleted_at = null,
			    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
			      'promoted_from_remote_jid', $8,
			      'identity_promoted_at', now(),
			      'identity_promotion_source', 'evolution_go_native'
			    ),
			    updated_at = now()
			where organization_id = $1::uuid and session_id = $2::uuid and id = $3::uuid
		`, session.OrganizationID, session.ID, target.ID, canonicalJID, message.ContactPhone, message.ContactName,
			lead.AssignedUserID, target.RemoteJID); err != nil {
			return nativeEvolutionConversation{}, false, err
		}
		// Message remote_jid is immutable provider-event provenance. Promotion
		// changes only the future conversation route and the alias map; rewriting
		// historical rows would make an old LID event look as if it was accepted
		// under the later canonical phone identity.
		if _, err := tx.Exec(ctx, `
			update public.whatsapp_contact_identity_aliases
			set canonical_jid = $4,
			    contact_phone = coalesce(contact_phone, nullif($5, '')),
			    last_seen_at = now()
			where organization_id = $1::uuid and session_id = $2::uuid
			  and (canonical_jid = $3 or alias_jid = $3)
		`, session.OrganizationID, session.ID, target.RemoteJID, canonicalJID, message.ContactPhone); err != nil {
			return nativeEvolutionConversation{}, false, err
		}
		target.RemoteJID = canonicalJID
	} else {
		desiredLeadID, err := safeNativeMergedLeadID(target.LeadID, "", lead.ID)
		if err != nil {
			return nativeEvolutionConversation{}, false, err
		}
		// Retire only unbound or same-card opaque routes before using the
		// canonical row. Their messages and binding ledger remain on the original
		// conversation; routes owned by another card are never touched. Doing this
		// before restoring a deleted target also preserves the active-route unique
		// index when both physical rows historically belonged to the same lead.
		for _, source := range sources {
			if source.LeadID != "" && (desiredLeadID == "" || source.LeadID != desiredLeadID) {
				continue
			}
			aliasRows, err := tx.Query(ctx, `
				select identity_alias.id::text, coalesce(identity_alias.lead_id::text, '')
				from public.whatsapp_contact_identity_aliases as identity_alias
				where identity_alias.organization_id = $1::uuid
				  and identity_alias.session_id = $2::uuid
				  and (
				    identity_alias.alias_jid = $3
				    or identity_alias.canonical_jid = $3
				  )
				order by identity_alias.id
				for update of identity_alias
			`, session.OrganizationID, session.ID, source.RemoteJID)
			if err != nil {
				return nativeEvolutionConversation{}, false, err
			}
			aliasIDs := []string{}
			aliasLeadConflict := false
			for aliasRows.Next() {
				var aliasID string
				var aliasLeadID string
				if err := aliasRows.Scan(&aliasID, &aliasLeadID); err != nil {
					aliasRows.Close()
					return nativeEvolutionConversation{}, false, err
				}
				aliasIDs = append(aliasIDs, aliasID)
				if aliasLeadID != "" && (desiredLeadID == "" || aliasLeadID != desiredLeadID) {
					aliasLeadConflict = true
				}
			}
			if err := aliasRows.Err(); err != nil {
				aliasRows.Close()
				return nativeEvolutionConversation{}, false, err
			}
			aliasRows.Close()
			if aliasLeadConflict {
				// The alias ledger is newer or more specific than this unbound
				// legacy route. Leave both route and alias untouched rather than
				// moving another card's identity into the canonical conversation.
				continue
			}
			if _, err := tx.Exec(ctx, `
				update public.whatsapp_conversations
				set deleted_at = coalesce(deleted_at, now()),
				    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
				      'identity_route_retired_at', now(),
				      'identity_route_replaced_by', $4
				    ),
				    updated_at = now()
				where organization_id = $1::uuid
				  and session_id = $2::uuid
				  and id = $3::uuid
			`, session.OrganizationID, session.ID, source.ID, target.ID); err != nil {
				return nativeEvolutionConversation{}, false, err
			}
			if len(aliasIDs) > 0 {
				if _, err := tx.Exec(ctx, `
					update public.whatsapp_contact_identity_aliases
					set canonical_jid = $4,
					    contact_phone = coalesce(contact_phone, nullif($5, '')),
					    last_seen_at = now()
					where organization_id = $1::uuid
					  and session_id = $2::uuid
					  and id = any($3::uuid[])
				`, session.OrganizationID, session.ID, aliasIDs, target.RemoteJID, message.ContactPhone); err != nil {
					return nativeEvolutionConversation{}, false, err
				}
			}
		}
		if targetDeleted {
			if _, err := tx.Exec(ctx, `
				update public.whatsapp_conversations
				set deleted_at = null, updated_at = now()
				where organization_id = $1::uuid and session_id = $2::uuid and id = $3::uuid
			`, session.OrganizationID, session.ID, target.ID); err != nil {
				return nativeEvolutionConversation{}, false, err
			}
		}
	}

	// Never merge histories from another physical conversation into the
	// canonical row. Message attribution and the binding ledger are scoped to
	// the original conversation id; moving rows would make old events appear in
	// the currently active card and can leak preview/unread state across cards.
	// Future traffic uses the canonical row while each retired legacy LID row
	// remains an intact, auditable history.
	return target, false, nil
}

func safeNativeMergedLeadID(targetLeadID string, sourceLeadID string, resolvedLeadID string) (string, error) {
	nonEmpty := uniqueStrings(targetLeadID, sourceLeadID, resolvedLeadID)
	if len(nonEmpty) > 1 {
		return "", fmt.Errorf("%w: LID promotion has conflicting lead ownership", ErrInvalidInput)
	}
	if len(nonEmpty) == 0 {
		return "", nil
	}
	// A previously linked opaque conversation is promoted only when the now
	// visible phone resolves to that same lead. Ambiguous/mismatched ownership
	// remains quarantined rather than exposing history to another person.
	if sourceLeadID != "" && resolvedLeadID == "" {
		return "", fmt.Errorf("%w: LID promotion could not verify existing lead ownership", ErrInvalidInput)
	}
	return nonEmpty[0], nil
}

func validateNativeConversationLeadShape(ctx context.Context, tx pgx.Tx, session nativeEvolutionSession, conversationID string, desiredLeadID string) error {
	var conflict bool
	if err := tx.QueryRow(ctx, `
		select
		  exists (
		    select 1 from public.whatsapp_messages
		    where organization_id = $1::uuid and session_id = $2::uuid and conversation_id = $3::uuid
		      and lead_id is not null and ($4 = '' or lead_id::text <> $4)
		  )
		  or exists (
		    select 1 from public.whatsapp_inbound_logs
		    where organization_id = $1::uuid and conversation_id = $3::uuid
		      and lead_id is not null and ($4 = '' or lead_id::text <> $4)
		  )
		  or exists (
		    select 1 from public.automation_executions
		    where organization_id = $1::uuid and conversation_id = $3::uuid
		      and lead_id is not null and ($4 = '' or lead_id::text <> $4)
		  )
		  or exists (
		    select 1 from public.conversation_ai_state
		    where organization_id = $1::uuid and conversation_id = $3::uuid
		      and lead_id is not null and ($4 = '' or lead_id::text <> $4)
		  )
		  or exists (
		    select 1 from public.automation_event_outbox
		    where organization_id = $1::uuid and conversation_id = $3::uuid
		      and lead_id is not null and ($4 = '' or lead_id::text <> $4)
		  )
	`, session.OrganizationID, session.ID, conversationID, desiredLeadID).Scan(&conflict); err != nil {
		return err
	}
	if conflict {
		return fmt.Errorf("%w: LID promotion found conflicting lead history", ErrInvalidInput)
	}
	return nil
}

func findSingleNativeEvolutionAliasLead(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	aliases []string,
) (nativeEvolutionLead, error) {
	aliases = uniqueStrings(aliases...)
	if len(aliases) == 0 {
		return nativeEvolutionLead{}, nil
	}
	rows, err := tx.Query(ctx, `
		select distinct alias.lead_id::text
		from public.whatsapp_contact_identity_aliases alias
		where alias.organization_id = $1::uuid
		  and alias.session_id = $2::uuid
		  and alias.alias_jid = any($3::text[])
		  and alias.lead_id is not null
		order by alias.lead_id::text
		limit 2
	`, session.OrganizationID, session.ID, aliases)
	if err != nil {
		return nativeEvolutionLead{}, err
	}
	defer rows.Close()
	leadIDs := []string{}
	for rows.Next() {
		var leadID string
		if err := rows.Scan(&leadID); err != nil {
			return nativeEvolutionLead{}, err
		}
		leadIDs = append(leadIDs, leadID)
	}
	if err := rows.Err(); err != nil {
		return nativeEvolutionLead{}, err
	}
	leadID, err := nativeSingleEvolutionAliasLeadID(leadIDs)
	if err != nil || leadID == "" {
		return nativeEvolutionLead{}, err
	}
	return findScopedNativeEvolutionLeadByID(ctx, tx, session.OrganizationID, leadID)
}

func nativeSingleEvolutionAliasLeadID(leadIDs []string) (string, error) {
	switch normalized := uniqueStrings(leadIDs...); len(normalized) {
	case 0:
		return "", nil
	case 1:
		return normalized[0], nil
	default:
		return "", errNativeEvolutionAliasLeadAmbiguous
	}
}

func findSingleNativeEvolutionLead(ctx context.Context, tx pgx.Tx, organizationID string, message nativeEvolutionMessage) (nativeEvolutionLead, error) {
	candidates := nativeContactPhoneCandidates(message)
	if len(candidates) == 0 {
		return nativeEvolutionLead{}, nil
	}
	rows, err := tx.Query(ctx, `
		select l.id::text, coalesce(l.assigned_user_id::text, ''), coalesce(l.name, '')
		from public.leads l
		where l.organization_id = $1::uuid
		  and l.phone is not null
		  and exists (
		    select 1
		    from unnest($2::text[]) candidate(value)
		    where normalize_phone(candidate.value) <> ''
		      and normalize_phone(l.phone) = normalize_phone(candidate.value)
		  )
		order by case when l.deal_status = 'open' then 0 else 1 end, l.created_at desc
		limit 2
	`, organizationID, candidates)
	if err != nil {
		return nativeEvolutionLead{}, err
	}
	defer rows.Close()
	matches := []nativeEvolutionLead{}
	for rows.Next() {
		var match nativeEvolutionLead
		if err := rows.Scan(&match.ID, &match.AssignedUserID, &match.Name); err != nil {
			return nativeEvolutionLead{}, err
		}
		matches = append(matches, match)
	}
	if err := rows.Err(); err != nil {
		return nativeEvolutionLead{}, err
	}
	return nativeSingleEvolutionLeadMatch(matches)
}

func nativeSingleEvolutionLeadMatch(matches []nativeEvolutionLead) (nativeEvolutionLead, error) {
	switch len(matches) {
	case 0:
		return nativeEvolutionLead{}, nil
	case 1:
		return matches[0], nil
	default:
		// Ambiguous phone ownership must stop before upsert. Treating ambiguity
		// as "not found" could create or attach a third lead for the same phone.
		return nativeEvolutionLead{}, errNativeEvolutionLeadPhoneAmbiguous
	}
}

func isNativeEvolutionLeadPhoneAmbiguous(err error) bool {
	if err == nil {
		return false
	}
	if errors.Is(err, errNativeEvolutionLeadPhoneAmbiguous) {
		return true
	}
	var postgresError *pgconn.PgError
	return errors.As(err, &postgresError) && postgresError.Code == "23505" &&
		strings.Contains(strings.ToLower(postgresError.Message), "whatsapp_lead_phone_ambiguous")
}

func isNativeLegacyLeadPhoneUniqueViolation(err error) bool {
	var postgresError *pgconn.PgError
	if !errors.As(err, &postgresError) || postgresError.Code != "23505" {
		return false
	}
	return postgresError.ConstraintName == "leads_org_phone_unique" ||
		strings.Contains(strings.ToLower(postgresError.Message), "leads_org_phone_unique")
}

func findScopedNativeEvolutionLeadByPhone(
	ctx context.Context,
	tx pgx.Tx,
	organizationID string,
	message nativeEvolutionMessage,
	originRoundRobinID string,
) (nativeEvolutionLead, error) {
	candidates := nativeContactPhoneCandidates(message)
	matchesByID := map[string]nativeEvolutionLead{}
	for _, candidate := range candidates {
		var match nativeEvolutionLead
		lookupSQL := `
			select lead.id::text, coalesce(lead.assigned_user_id::text, ''), coalesce(lead.name, '')
			from public.find_lead_by_normalized_phone($1::uuid, $2) as lead
		`
		lookupArgs := []any{organizationID, candidate}
		if scopedRoundRobinID := strings.TrimSpace(originRoundRobinID); scopedRoundRobinID != "" {
			lookupSQL = `
				select lead.id::text, coalesce(lead.assigned_user_id::text, ''), coalesce(lead.name, '')
				from public.find_lead_by_normalized_phone(
				  $1::uuid,
				  $2,
				  $3::uuid
				) as lead
			`
			lookupArgs = append(lookupArgs, scopedRoundRobinID)
		}
		err := tx.QueryRow(ctx, lookupSQL, lookupArgs...).Scan(
			&match.ID,
			&match.AssignedUserID,
			&match.Name,
		)
		if errors.Is(err, pgx.ErrNoRows) {
			continue
		}
		if err != nil {
			return nativeEvolutionLead{}, err
		}
		matchesByID[match.ID] = match
		if len(matchesByID) > 1 {
			return nativeEvolutionLead{}, errNativeEvolutionLeadPhoneAmbiguous
		}
	}
	for _, match := range matchesByID {
		return match, nil
	}
	return nativeEvolutionLead{}, nil
}

type nativeWhatsAppConversationLeadBinding struct {
	Success        bool   `json:"success"`
	Changed        bool   `json:"changed"`
	IsCurrent      bool   `json:"is_current"`
	Stale          bool   `json:"stale"`
	ConversationID string `json:"conversation_id"`
	LeadID         string `json:"lead_id"`
	ActiveLeadID   string `json:"active_lead_id"`
	BindingID      string `json:"binding_id"`
}

func activateNativeWhatsAppConversationLeadBinding(
	ctx context.Context,
	tx pgx.Tx,
	organizationID string,
	conversationID string,
	leadID string,
	providerMessageID string,
	routingSnapshot *nativeIngressRoutingSnapshot,
) (string, bool, error) {
	var rawResult string
	var err error
	if routingSnapshot != nil {
		if routingSnapshot.ConversationID != "" && routingSnapshot.ConversationID != conversationID {
			return "", false, errors.New("WhatsApp conversation changed after ingress routing snapshot")
		}
		err = tx.QueryRow(ctx, `
			select public.activate_whatsapp_conversation_lead_binding_if_current(
			  p_organization_id => $1::uuid,
			  p_conversation_id => $2::uuid,
			  p_lead_id => $3::uuid,
			  p_provider_message_id => nullif($4, ''),
			  p_expected_active_binding_id => nullif($5, '')::uuid,
			  p_expected_current_lead_id => nullif($6, '')::uuid
			)::text
		`, organizationID, conversationID, leadID, strings.TrimSpace(providerMessageID),
			routingSnapshot.ActiveBindingID, routingSnapshot.CurrentLeadID).Scan(&rawResult)
	} else {
		err = tx.QueryRow(ctx, `
			select public.activate_whatsapp_conversation_lead_binding(
			  p_organization_id => $1::uuid,
			  p_conversation_id => $2::uuid,
			  p_lead_id => $3::uuid,
			  p_provider_message_id => nullif($4, '')
			)::text
		`, organizationID, conversationID, leadID, strings.TrimSpace(providerMessageID)).Scan(&rawResult)
	}
	if err != nil {
		return "", false, err
	}
	var binding nativeWhatsAppConversationLeadBinding
	if err := json.Unmarshal([]byte(rawResult), &binding); err != nil {
		return "", false, fmt.Errorf("decode WhatsApp conversation lead binding: %w", err)
	}
	if !binding.Success || strings.TrimSpace(binding.BindingID) == "" ||
		binding.ConversationID != conversationID || binding.LeadID != leadID {
		return "", false, errors.New("WhatsApp conversation lead binding was not activated")
	}
	activeLeadID := strings.TrimSpace(binding.ActiveLeadID)
	if strings.TrimSpace(activeLeadID) == "" {
		return "", false, errors.New("WhatsApp conversation lead binding has no active conversation lead")
	}
	if binding.IsCurrent && (binding.Stale || activeLeadID != leadID) {
		return "", false, errors.New("WhatsApp conversation lead binding returned inconsistent current state")
	}
	historicalReplay := !binding.IsCurrent
	if historicalReplay && strings.TrimSpace(providerMessageID) == "" {
		return "", false, errors.New("WhatsApp conversation lead binding returned a historical result without provider identity")
	}
	return activeLeadID, historicalReplay, nil
}

func nativeEvolutionMessageLeadID(conversation nativeEvolutionConversation) string {
	if conversation.LeadResolutionQuarantineReason != "" || conversation.PrivateCollisionRoute {
		return ""
	}
	if leadID := strings.TrimSpace(conversation.MessageLeadID); leadID != "" {
		return leadID
	}
	return strings.TrimSpace(conversation.LeadID)
}

func createAuthorizedNativeLead(ctx context.Context, tx pgx.Tx, session nativeEvolutionSession, message nativeEvolutionMessage, rule nativeInboundRule) (nativeEvolutionLead, error) {
	if message.ContactPhone == "" || !nativeCTWAIntakeEligible(message) {
		return nativeEvolutionLead{}, nil
	}
	ctwaConfirmationMethod := nativeCTWAAdConfirmationMethod(message)
	if ctwaConfirmationMethod == "" {
		return nativeEvolutionLead{}, nil
	}
	ownerUserID, err := resolveNativeActiveSessionOwner(ctx, tx, session)
	if err != nil {
		return nativeEvolutionLead{}, err
	}
	if ownerUserID == "" {
		return nativeEvolutionLead{}, errors.New("active WhatsApp session owner is required for CTWA card creation")
	}
	propertyID, err := resolveNativeCampaignProperty(ctx, tx, session.OrganizationID, message.CampaignPropertyCode)
	if err != nil {
		return nativeEvolutionLead{}, err
	}

	assignment := nativeLeadAssignment{}
	intakeDestination := distribution.IntakeDestination{}
	if rule.ManagedMessageDistribution {
		assignment, err = resolveNativeLeadAssignment(ctx, tx, session, nativeCTWALeadAssignmentRule(rule))
		if err != nil {
			return nativeEvolutionLead{}, err
		}
	} else {
		if rule.IngressSnapshotPresent && !rule.CanonicalIntakeResolved {
			return nativeEvolutionLead{}, errors.New("non-managed WhatsApp CTWA intake is missing a canonical ingress routing decision")
		}
		if rule.CanonicalIntakeResolved {
			intakeDestination, err = lockNativeCTWAIntakeDestination(
				ctx,
				tx,
				session.OrganizationID,
				rule.TargetRoundRobinID,
			)
		} else {
			intakeDestination, err = resolveNativeCTWAIntakeDestination(
				ctx,
				tx,
				session,
				message,
				propertyID,
			)
		}
		if err != nil {
			return nativeEvolutionLead{}, err
		}
		if intakeDestination.RoundRobinID != nil {
			assignment.RoundRobinID = *intakeDestination.RoundRobinID
		} else {
			// A deliberate no-queue result retains the historical connection-owner
			// fallback. Queue-scoped intake is left unassigned until the canonical
			// distributor selects its member below.
			assignment.UserID, err = resolveNativeActiveSessionOwner(ctx, tx, session)
			if err != nil {
				return nativeEvolutionLead{}, err
			}
		}
	}
	createdBy := ownerUserID
	targetRoundRobinID := assignment.RoundRobinID
	attribution := nativeCampaignAttribution(message)
	metadataPayload := map[string]any{
		"source":                                "whatsapp",
		"whatsapp_session_id":                   session.ID,
		"remote_jid":                            message.RemoteJID,
		"matched_rule_id":                       rule.ID,
		"managed_whatsapp_message_distribution": rule.ManagedMessageDistribution,
		"target_team_id":                        assignment.TeamID,
		"target_round_robin_id":                 targetRoundRobinID,
		"campaign_label":                        firstNonEmpty(rule.CampaignLabel, message.CampaignHeadline),
		"ctwa_ad_confirmed":                     true,
		"whatsapp_lead_creation_contract":       "ctwa_ad_v2",
		"ctwa_confirmation_method":              ctwaConfirmationMethod,
		"whatsapp_initial_provider_event_id":    session.ID + ":" + message.ProviderMessageID,
		"whatsapp_attribution":                  attribution,
		"property_id":                           propertyID,
	}
	if rule.ManagedMessageDistribution {
		metadataPayload["managed_whatsapp_initial_provider_event_id"] = session.ID + ":" + message.ProviderMessageID
	}
	if !rule.ManagedMessageDistribution {
		metadataPayload["distribution_deferred"] = true
	}
	metadata := jsonb(metadataPayload)
	sourceDetailFallback := "WhatsApp Meta Ads"

	var lead nativeEvolutionLead
	upsertTx, err := tx.Begin(ctx)
	if err != nil {
		return nativeEvolutionLead{}, err
	}
	err = upsertTx.QueryRow(ctx, `
		select id::text, coalesce(assigned_user_id::text, ''), coalesce(name, ''), is_new_lead
		from public.upsert_whatsapp_webhook_lead(
		  p_organization_id => $1::uuid,
		  p_name => $2,
		  p_phone => $3,
		  p_whatsapp => $3,
		  p_whatsapp_avatar_url => null::text,
		  p_whatsapp_avatar_synced_at => null::timestamptz,
		  p_source_detail => nullif($4, ''),
		  p_source_session_id => $5::uuid,
		  p_initial_message => nullif($6, ''),
		  p_message => nullif($6, ''),
		  p_property_code => nullif($13, ''),
		  p_property_id => nullif($14, '')::uuid,
		  p_interest_property_id => nullif($14, '')::uuid,
		  p_assigned_user_id => nullif($7, '')::uuid,
		  p_assigned_at => case when nullif($7, '') is null then null else $8::timestamptz end,
		  p_pipeline_id => nullif($10, '')::uuid,
		  p_stage_id => nullif($11, '')::uuid,
		  p_created_by => nullif($12, '')::uuid,
		  p_first_touch_at => $8::timestamptz,
		  p_first_touch_channel => 'whatsapp',
		  p_last_contact_at => $8::timestamptz,
		  p_metadata => $9::jsonb,
		  p_origin_round_robin_id => nullif($15, '')::uuid
		)
	`, session.OrganizationID, firstNonEmpty(message.ContactName, message.ContactPhone), leadPhoneFromWhatsAppPN(message.ContactPhone),
		firstNonEmpty(rule.CampaignLabel, message.CampaignHeadline, rule.SourceLabel, sourceDetailFallback), session.ID, message.Content,
		assignment.UserID, message.SentAt, metadata, assignment.PipelineID, assignment.StageID, createdBy,
		message.CampaignPropertyCode, propertyID, targetRoundRobinID).Scan(
		&lead.ID,
		&lead.AssignedUserID,
		&lead.Name,
		&lead.IsNew,
	)
	if err != nil {
		_ = upsertTx.Rollback(ctx)
		if errors.Is(err, pgx.ErrNoRows) {
			// The database guard is intentionally a second fail-closed layer for
			// every CTWA creation mode. Committing a conversation/message without the
			// requested lead would consume the provider event and lose the lead.
			return nativeEvolutionLead{}, errors.New("WhatsApp CTWA lead creation context was rejected")
		}
		if isNativeLegacyLeadPhoneUniqueViolation(err) {
			lead, err = findSingleNativeEvolutionLead(ctx, tx, session.OrganizationID, message)
			if err != nil {
				return nativeEvolutionLead{}, err
			}
			if lead.ID == "" {
				return nativeEvolutionLead{}, errors.New("legacy WhatsApp phone uniqueness conflict could not recover a lead")
			}
			lead.ScopeCompatibilityFallback = true
			lead.RequestedOriginRoundRobinID = targetRoundRobinID
			if _, updateErr := tx.Exec(ctx, `
				update public.leads
				set metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
				      'whatsapp_queue_scope_compatibility', jsonb_build_object(
				        'mode', 'legacy_global_phone_unique',
				        'requested_origin_round_robin_id', nullif($3, '')::uuid,
				        'provider_message_id', $4,
				        'recorded_at', now()
				      )
				    ),
				    updated_at = now()
				where organization_id = $1::uuid and id = $2::uuid
			`, session.OrganizationID, lead.ID, targetRoundRobinID, message.ProviderMessageID); updateErr != nil {
				return nativeEvolutionLead{}, updateErr
			}
		} else {
			return nativeEvolutionLead{}, err
		}
	} else if commitErr := upsertTx.Commit(ctx); commitErr != nil {
		return nativeEvolutionLead{}, commitErr
	}
	if !rule.ManagedMessageDistribution && targetRoundRobinID != "" {
		var persistedOriginRoundRobinID string
		if err := tx.QueryRow(ctx, `
			select
			  coalesce(origin_round_robin_id::text, ''),
			  coalesce(assigned_user_id::text, ''),
			  coalesce(name, '')
			from public.leads
			where organization_id = $1::uuid and id = $2::uuid
			for update
		`, session.OrganizationID, lead.ID).Scan(
			&persistedOriginRoundRobinID,
			&lead.AssignedUserID,
			&lead.Name,
		); err != nil {
			return nativeEvolutionLead{}, err
		}
		if !strings.EqualFold(strings.TrimSpace(persistedOriginRoundRobinID), targetRoundRobinID) {
			lead.ScopeCompatibilityFallback = true
			lead.RequestedOriginRoundRobinID = targetRoundRobinID
			if _, err := tx.Exec(ctx, `
				update public.leads
				set metadata = (coalesce(metadata, '{}'::jsonb) - 'distribution_deferred')
				      || jsonb_build_object(
				        'whatsapp_queue_scope_compatibility', jsonb_build_object(
				          'mode', 'legacy_global_phone_unique',
				          'requested_origin_round_robin_id', $3::uuid,
				          'provider_message_id', $4,
				          'recorded_at', now()
				        )
				      ),
				    updated_at = now()
				where organization_id = $1::uuid and id = $2::uuid
			`, session.OrganizationID, lead.ID, targetRoundRobinID, message.ProviderMessageID); err != nil {
				return nativeEvolutionLead{}, err
			}
			// During A1/A2 the legacy global phone index can force a queue-B event
			// onto an existing queue-A card. Never redistribute or cosmetically
			// relabel that card; B2 enables the next event to create its own scope.
			return lead, nil
		}
	}
	if rule.ManagedMessageDistribution && lead.IsNew {
		if err := tx.QueryRow(ctx, `
			select coalesce(assigned_user_id::text, ''), coalesce(name, '')
			from public.leads
			where organization_id = $1::uuid and id = $2::uuid
		`, session.OrganizationID, lead.ID).Scan(&lead.AssignedUserID, &lead.Name); err != nil {
			return nativeEvolutionLead{}, err
		}
	}
	if rule.ManagedMessageDistribution {
		return lead, nil
	}
	var roundRobinID *string
	if targetRoundRobinID != "" {
		roundRobinID = &targetRoundRobinID
	}
	distributionSource := "whatsapp"
	distributionResult, err := distribution.Distribute(ctx, tx, distribution.Request{
		OrganizationID:     session.OrganizationID,
		LeadID:             lead.ID,
		IdempotencyKey:     distribution.StableKey("whatsapp-native", session.ID, message.ProviderMessageID),
		RoundRobinID:       roundRobinID,
		RoundRobinResolved: true,
		PreserveAssignee:   distribution.PreserveAssigneeForIntake(!lead.IsNew, intakeDestination),
		Source:             &distributionSource,
		OccurredAt:         message.SentAt,
	})
	if err != nil {
		return nativeEvolutionLead{}, err
	}
	if distributionResult.AssignedUserID != nil {
		lead.AssignedUserID = *distributionResult.AssignedUserID
	} else {
		// A deliberate no-queue outcome does not clear the active session owner
		// assigned during CTWA upsert. Read back the canonical row rather than
		// presenting a null assignee on the new conversation.
		if err := tx.QueryRow(ctx, `
			select coalesce(assigned_user_id::text, '')
			from public.leads
			where organization_id = $1::uuid and id = $2::uuid
		`, session.OrganizationID, lead.ID).Scan(&lead.AssignedUserID); err != nil {
			return nativeEvolutionLead{}, err
		}
	}
	return lead, nil
}

func resolveNativeCTWAIntakeDestination(
	ctx context.Context,
	queryer distribution.Queryer,
	session nativeEvolutionSession,
	message nativeEvolutionMessage,
	propertyID string,
) (distribution.IntakeDestination, error) {
	pipelineID, err := resolveNativeCTWAIntakePipeline(ctx, queryer, session.OrganizationID)
	if err != nil {
		return distribution.IntakeDestination{}, err
	}
	return distribution.ResolveIntakeDestination(ctx, queryer, distribution.IntakeContext{
		OrganizationID:       session.OrganizationID,
		RequireExplicitRule:  true,
		PipelineID:           pipelineID,
		Source:               "whatsapp",
		PropertyID:           nativeOptionalTextPointer(propertyID),
		InterestPropertyID:   nativeOptionalTextPointer(propertyID),
		SourceSessionID:      nativeOptionalTextPointer(session.ID),
		UTMCampaign:          nativeOptionalTextPointer(message.CampaignHeadline),
		LeadMetaCampaignName: nativeOptionalTextPointer(message.CampaignHeadline),
		MetaCampaignID:       nativeOptionalTextPointer(message.CampaignSourceID),
	})
}

func resolveNativeCTWAIntakePipeline(
	ctx context.Context,
	queryer distribution.Queryer,
	organizationID string,
) (*string, error) {
	var pipelineID string
	err := queryer.QueryRow(ctx, `
		select pipeline.id::text
		from public.pipelines as pipeline
		where pipeline.organization_id = $1::uuid
		  and coalesce(pipeline.is_active, true) = true
		order by
		  coalesce(pipeline.is_default, false) desc,
		  coalesce(pipeline.position, 0) asc,
		  pipeline.created_at asc,
		  pipeline.id asc
		limit 1
		for share
	`, strings.TrimSpace(organizationID)).Scan(&pipelineID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("resolve WhatsApp intake pipeline: %w", err)
	}
	pipelineID = strings.ToLower(strings.TrimSpace(pipelineID))
	if pipelineID == "" {
		return nil, errors.New("resolved WhatsApp intake pipeline is empty")
	}
	return &pipelineID, nil
}

func lockNativeCTWAIntakeDestination(
	ctx context.Context,
	queryer distribution.Queryer,
	organizationID string,
	roundRobinID string,
) (distribution.IntakeDestination, error) {
	roundRobinID = strings.TrimSpace(roundRobinID)
	if roundRobinID == "" {
		return distribution.IntakeDestination{Resolved: true}, nil
	}
	var lockedRoundRobinID string
	var reentryBehavior string
	err := queryer.QueryRow(ctx, `
		select
		  queue.id::text,
		  case
		    when lower(btrim(coalesce(
		      nullif(queue.reentry_behavior, ''),
		      nullif(queue.rules->>'reentry_behavior', ''),
		      'redistribute'
		    ))) = 'keep_assignee' then 'keep_assignee'
		    else 'redistribute'
		  end
		from public.round_robins as queue
		where queue.organization_id = $1::uuid
		  and queue.id = $2::uuid
		for share
	`, strings.TrimSpace(organizationID), roundRobinID).Scan(&lockedRoundRobinID, &reentryBehavior)
	if errors.Is(err, pgx.ErrNoRows) {
		return distribution.IntakeDestination{}, fmt.Errorf(
			"%w: frozen WhatsApp intake queue was deleted or is outside the organization",
			distribution.ErrInvalidIntakeRouting,
		)
	}
	if err != nil {
		return distribution.IntakeDestination{}, fmt.Errorf("lock frozen WhatsApp intake queue: %w", err)
	}
	if !strings.EqualFold(strings.TrimSpace(lockedRoundRobinID), roundRobinID) {
		return distribution.IntakeDestination{}, fmt.Errorf(
			"%w: frozen WhatsApp intake queue changed while locking",
			distribution.ErrInvalidIntakeRouting,
		)
	}
	lockedRoundRobinID = strings.ToLower(strings.TrimSpace(lockedRoundRobinID))
	return distribution.IntakeDestination{
		RoundRobinID:    &lockedRoundRobinID,
		ReentryBehavior: reentryBehavior,
		Resolved:        true,
	}, nil
}

func nativeOptionalTextPointer(value string) *string {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil
	}
	return &value
}

func nativeCTWALeadAssignmentRule(rule nativeInboundRule) nativeInboundRule {
	if rule.ManagedMessageDistribution {
		return rule
	}
	// CTWA without a canonical managed queue falls back only to the active
	// session owner. Legacy rule users, teams, pipelines and round robins must
	// not bypass canonical schedules, tags or redistribution.
	return nativeInboundRule{}
}

func nativeTargetRoundRobinID(rule nativeInboundRule, assignment nativeLeadAssignment) string {
	if rule.ManagedMessageDistribution {
		return rule.TargetRoundRobinID
	}
	return assignment.RoundRobinID
}

func resolveNativeCampaignProperty(ctx context.Context, tx pgx.Tx, organizationID string, rawCode string) (string, error) {
	code := strings.TrimSpace(rawCode)
	if code == "" {
		return "", nil
	}
	rows, err := tx.Query(ctx, `
		select property.id::text
		from public.properties property
		where property.organization_id = $1::uuid
		  and (
		    btrim(coalesce(property.code, '')) = $2
		    or btrim(coalesce(property.referencia_alternativa, '')) = $2
		    or btrim(coalesce(property.external_id, '')) = $2
		    or btrim(coalesce(property.imoview_codigo, '')) = $2
		    or btrim(coalesce(property.vista_codigo, '')) = $2
		  )
		order by property.updated_at desc, property.id
		limit 2
		for share
	`, organizationID, code)
	if err != nil {
		return "", err
	}
	defer rows.Close()
	matches := make([]string, 0, 2)
	for rows.Next() {
		var propertyID string
		if err := rows.Scan(&propertyID); err != nil {
			return "", err
		}
		matches = append(matches, propertyID)
	}
	if err := rows.Err(); err != nil {
		return "", err
	}
	// Duplicate property codes are unsafe: never guess and never cross an
	// organization boundary merely because an external reference matches.
	if len(matches) != 1 {
		return "", nil
	}
	return matches[0], nil
}

func insertNativeEvolutionMessage(ctx context.Context, tx pgx.Tx, session nativeEvolutionSession, conversation nativeEvolutionConversation, message nativeEvolutionMessage, captureState, attendanceEntryID string, externalOutbound bool) (bool, string, string, error) {
	suppressedFingerprint := ""
	if captureState == "suppressed" {
		suppressedFingerprint = nativeManagedWhatsAppMessageFingerprint(
			session.OrganizationID, session.ID, message.ProviderMessageID, message.Content,
		)
		// Logical replication can publish the INSERT even when an UPDATE in the
		// same transaction clears its fields. Never write pre-attendance content
		// or media to the message row in the first place. The caller retains the
		// original provider event for transient rule/lead-intake evaluation.
		message.Content = ""
		message.MediaURL = ""
		message.MediaBase64 = ""
		message.MediaMimeType = ""
		message.MediaStoragePath = ""
		message.MediaSize = 0
		message.MediaStatus = ""
		message.MediaError = ""
	}
	if conversation.LeadResolutionQuarantineReason != "" {
		// Keep neutral provider evidence, but never start or preserve a media
		// transfer on behalf of whichever card currently owns this thread.
		message.MediaURL = ""
		message.MediaBase64 = ""
		message.MediaMimeType = ""
		message.MediaStoragePath = ""
		message.MediaSize = 0
		message.MediaStatus = ""
		message.MediaError = ""
	}
	metadata := nativeEvolutionMessageMetadata(message, conversation)
	if externalOutbound {
		metadata["whatsapp_observation_origin"] = "external_session"
	}
	if captureState == "suppressed" {
		metadata = map[string]any{
			"source": "evolution_go_webhook",
			"whatsapp_attendance_capture": map[string]any{
				"state":               "suppressed",
				"message_fingerprint": suppressedFingerprint,
			},
		}
	}
	if attendanceEntryID != "" {
		metadata["attendance_entry_id"] = attendanceEntryID
		metadata["whatsapp_attendance_capture"] = map[string]any{
			"state":               "captured",
			"attendance_entry_id": attendanceEntryID,
		}
	}
	if message.automationReplyInboxID != "" {
		metadata["automation_reply_inbox_id"] = message.automationReplyInboxID
	}
	messageMetadata := jsonb(metadata)
	var existingID, existingConversationID, existingLeadID, existingStatus, existingCaptureState string
	rows, err := tx.Query(ctx, `
		select id::text, conversation_id::text, coalesce(lead_id::text, ''), status,
		       coalesce(capture_state, 'captured')
		from public.whatsapp_messages
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and (
		    message_id = $3 or provider_message_id = $3 or client_message_id = $3
		  )
		order by id
		limit 2
		for update
	`, session.OrganizationID, session.ID, message.ProviderMessageID)
	if err != nil {
		return false, "", "", err
	}
	existingCount := 0
	for rows.Next() {
		existingCount++
		if existingCount > 1 {
			rows.Close()
			return false, "", "", errors.New("WhatsApp message provider identity conflict")
		}
		if err := rows.Scan(&existingID, &existingConversationID, &existingLeadID, &existingStatus, &existingCaptureState); err != nil {
			rows.Close()
			return false, "", "", err
		}
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return false, "", "", err
	}
	rows.Close()
	if existingCount == 1 {
		expectedLeadID := nativeEvolutionMessageLeadID(conversation)
		if existingConversationID != conversation.ID {
			return false, "", "", errors.New("WhatsApp message conversation identity conflict")
		}
		if existingLeadID != "" && existingLeadID != expectedLeadID {
			return false, "", "", errors.New("WhatsApp message lead identity conflict")
		}
		if existingCaptureState == "unlinked_ephemeral" || existingCaptureState == "promoted_unlinked" ||
			existingCaptureState == "observed_unattended" {
			if existingLeadID != expectedLeadID ||
				(existingCaptureState == "unlinked_ephemeral" && existingLeadID != "") ||
				(existingCaptureState != "unlinked_ephemeral" && existingLeadID == "") {
				return false, "", "", errors.New("WhatsApp unlinked message replay identity conflict")
			}
			// Provider retries cannot restore content/media after retention or
			// mutate a message that was explicitly promoted to lead history.
			return false, existingConversationID, existingID, nil
		}
		incomingStatus := "received"
		if message.FromMe {
			incomingStatus = "sent"
		}
		status := nativeMonotonicStatus(existingStatus, incomingStatus)
		_, err = tx.Exec(ctx, `
			update public.whatsapp_messages
			set lead_id = coalesce(lead_id, nullif($15, '')::uuid),
			    provider_message_id = coalesce(provider_message_id, $4),
			    message_id = coalesce(message_id, $4),
			    status = $5,
			    content = case when capture_state = 'suppressed' then null else coalesce(content, nullif($6, '')) end,
			    media_url = case when capture_state = 'suppressed' then null else coalesce(media_url, nullif($7, '')) end,
			    media_mime_type = case when capture_state = 'suppressed' then null else coalesce(media_mime_type, nullif($8, '')) end,
			    media_storage_path = case when capture_state = 'suppressed' then null else coalesce(media_storage_path, nullif($9, '')) end,
			    media_status = case
			      when capture_state = 'suppressed' then null
			      when coalesce(media_storage_path, nullif($9, '')) is not null then 'ready'
			      when media_status in ('ready', 'pending') then media_status
			      else coalesce(nullif($12, ''), media_status)
			    end,
			    media_error = case
			      when capture_state = 'suppressed' then null
			      when coalesce(media_storage_path, nullif($9, '')) is not null then null
			      when media_status in ('ready', 'pending') then media_error
			      else coalesce(nullif($13, ''), media_error)
			    end,
			    media_size = case when capture_state = 'suppressed' then null else coalesce(media_size, nullif($11, 0)) end,
			    sent_at = coalesce(sent_at, $10),
			    received_at = case when from_me then received_at else coalesce(received_at, now()) end,
			    metadata = case when capture_state = 'suppressed' then coalesce(metadata, '{}'::jsonb) else coalesce(metadata, '{}'::jsonb) || $14::jsonb end,
			    updated_at = now()
			where organization_id = $1::uuid and session_id = $2::uuid and id = $3::uuid
		`, session.OrganizationID, session.ID, existingID, message.ProviderMessageID, status, message.Content, message.MediaURL, message.MediaMimeType, message.MediaStoragePath, message.SentAt, message.MediaSize, message.MediaStatus, message.MediaError, messageMetadata, expectedLeadID)
		return false, existingConversationID, existingID, err
	}

	status := "received"
	direction := "inbound"
	if message.FromMe {
		status = "sent"
		direction = "outbound"
	}
	mediaStatus := message.MediaStatus
	mediaError := message.MediaError
	if nativeEvolutionMessageHasVisibleCapture(captureState) && conversation.LeadResolutionQuarantineReason == "" && nativeIsMediaType(message.MessageType) {
		if message.MediaStoragePath != "" {
			mediaStatus = "ready"
			mediaError = ""
		} else if mediaStatus == "" {
			mediaStatus = "pending"
		}
	}
	var insertedID string
	err = tx.QueryRow(ctx, `
		insert into public.whatsapp_messages (
			organization_id, conversation_id, session_id, lead_id,
			provider_message_id, message_id, from_me, direction, content,
			message_type, media_url, media_mime_type, media_storage_path,
			media_status, media_error, media_size, remote_jid, sender_jid,
			sender_name, status, sent_at, received_at, metadata, capture_state
		) values (
			$1::uuid, $2::uuid, $3::uuid, nullif($4, '')::uuid,
			$5, $5, $6, $7, nullif($8, ''),
			$9, nullif($10, ''), nullif($11, ''), nullif($12, ''),
			nullif($13, ''), nullif($14, ''), nullif($15, 0), $16, nullif($17, ''),
			nullif($18, ''), $19, $20, case when $6 then null else now() end,
			$21::jsonb, $22
		)
		on conflict (conversation_id, message_id) do nothing
		returning id::text
	`, session.OrganizationID, conversation.ID, session.ID, nativeEvolutionMessageLeadID(conversation),
		message.ProviderMessageID, message.FromMe, direction, message.Content,
		message.MessageType, message.MediaURL, message.MediaMimeType, message.MediaStoragePath,
		mediaStatus, mediaError, message.MediaSize, conversation.RemoteJID, message.SenderJID,
		message.SenderName, status, message.SentAt, messageMetadata, captureState).Scan(&insertedID)
	if errors.Is(err, pgx.ErrNoRows) {
		var conflictedLeadID string
		if err := tx.QueryRow(ctx, `
			select id::text, coalesce(lead_id::text, '') from public.whatsapp_messages
			where organization_id = $1::uuid and session_id = $2::uuid
			  and conversation_id = $3::uuid and message_id = $4
			limit 1
		`, session.OrganizationID, session.ID, conversation.ID, message.ProviderMessageID).Scan(&insertedID, &conflictedLeadID); err != nil {
			return false, "", "", err
		}
		expectedLeadID := nativeEvolutionMessageLeadID(conversation)
		if conflictedLeadID != expectedLeadID {
			return false, "", "", errors.New("WhatsApp message lead identity conflict")
		}
		return false, conversation.ID, insertedID, nil
	}
	return err == nil, conversation.ID, insertedID, err
}

// Defense in depth for any suppressed row written by an older code path.
// Current intake already inserts a redacted row before logical replication.
func redactSuppressedNativeMessage(ctx context.Context, tx pgx.Tx, session nativeEvolutionSession, messageRowID string) error {
	_, err := tx.Exec(ctx, `
		update public.whatsapp_messages
		set content = null,
		    media_url = null,
		    media_mime_type = null,
		    media_storage_path = null,
		    media_status = null,
		    media_error = null,
		    media_size = null,
		    metadata = jsonb_build_object(
		      'source', 'evolution_go_webhook',
		      'whatsapp_attendance_capture', jsonb_build_object(
		        'state', 'suppressed',
		        'message_fingerprint', metadata->'whatsapp_attendance_capture'->>'message_fingerprint'
		      )
		    ),
		    updated_at = now()
		where organization_id = $1::uuid
		  and session_id = $2::uuid
		  and id = $3::uuid
		  and capture_state = 'suppressed'
	`, session.OrganizationID, session.ID, messageRowID)
	return err
}

func nativeEvolutionMessageMetadata(message nativeEvolutionMessage, conversations ...nativeEvolutionConversation) map[string]any {
	conversation := nativeEvolutionConversation{}
	if len(conversations) > 0 {
		conversation = conversations[0]
	}
	metadata := map[string]any{
		"source": "evolution_go_webhook",
		"whatsapp_event_binding_is_current": conversation.LeadResolutionQuarantineReason == "" &&
			!conversation.HistoricalBindingReplay &&
			nativeEvolutionMessageLeadID(conversation) == strings.TrimSpace(conversation.LeadID),
		"whatsapp_attribution": nativeCampaignAttribution(message),
		"whatsapp_referral":    nativeCampaignReferralSnapshot(message),
	}
	appendNativePresentationMetadata(metadata, message)
	if conversation.LeadResolutionQuarantineReason != "" {
		metadata["lead_resolution_quarantine"] = map[string]any{
			"reason":      conversation.LeadResolutionQuarantineReason,
			"terminal":    true,
			"retryable":   false,
			"recorded_at": time.Now().UTC().Format(time.RFC3339Nano),
		}
	}
	if conversation.LeadScopeCompatibilityFallback {
		metadata["lead_scope_compatibility"] = map[string]any{
			"mode":                            "legacy_global_phone_unique",
			"requested_origin_round_robin_id": conversation.RequestedOriginRoundRobinID,
		}
	}
	return metadata
}

func updateNativeEvolutionConversation(ctx context.Context, tx pgx.Tx, session nativeEvolutionSession, conversation nativeEvolutionConversation, message nativeEvolutionMessage) (bool, error) {
	preview := nativeEvolutionPreview(message)
	unreadIncrement := 0
	if !message.FromMe {
		unreadIncrement = 1
	}
	expectedLeadID := nativeEvolutionMessageLeadID(conversation)
	tag, err := tx.Exec(ctx, `
		update public.whatsapp_conversations
		set last_message = case when last_message_at is null or last_message_at <= $4 then $5 else last_message end,
		    last_message_preview = case when last_message_at is null or last_message_at <= $4 then $5 else last_message_preview end,
		    last_message_at = greatest(coalesce(last_message_at, $4), $4),
		    unread_count = greatest(0, coalesce(unread_count, 0) + $6),
		    contact_name = case
		      when contact_name is null or contact_name = '' or contact_name = remote_jid
		        or contact_name like '%@lid' or contact_name like '%@s.whatsapp.net'
		        or contact_name = coalesce(contact_phone, '')
		      then coalesce(nullif($7, ''), contact_name)
		      else contact_name
		    end,
		    contact_phone = coalesce(nullif(contact_phone, ''), nullif($8, '')),
		    updated_at = now()
		where organization_id = $1::uuid and session_id = $2::uuid and id = $3::uuid
		  and lead_id is not distinct from nullif($9, '')::uuid
	`, session.OrganizationID, session.ID, conversation.ID, message.SentAt, preview, unreadIncrement, message.ContactName, message.ContactPhone, expectedLeadID)
	if err != nil {
		return false, err
	}
	return tag.RowsAffected() == 1, nil
}

type nativeEvolutionLockedMessageTarget struct {
	ID                  string
	ConversationID      string
	LeadID              string
	MessageID           string
	ProviderMessageID   string
	ClientMessageID     string
	CanonicalProviderID string
	SentAt              *time.Time
	CaptureState        string
	ExpiredUnlinked     bool
}

var errNativeEvolutionTransportIdentityConflict = errors.New("WhatsApp transport identity conflict")
var errNativeReceiptTargetsPending = errors.New("WhatsApp receipt targets pending")

func nativeCanonicalProviderIdentity(providerMessageID string, messageID string) string {
	return firstNonEmpty(strings.TrimSpace(providerMessageID), strings.TrimSpace(messageID))
}

// lockNativeEvolutionMessageTarget keeps the webhook mutation lock order
// aligned with rebind and outbox finalization: conversation first, message
// second. The first CTE only discovers an immutable row id without locking it;
// after the conversation lock is held, the final join revalidates and locks the
// exact target message from the same statement snapshot.
func lockNativeEvolutionMessageTarget(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	providerIdentity string,
) (nativeEvolutionLockedMessageTarget, error) {
	rows, err := tx.Query(ctx, `
		with target_identity as materialized (
			select message.id, message.conversation_id
			from public.whatsapp_messages as message
			where message.organization_id = $1::uuid
			  and message.session_id = $2::uuid
			  and (
				message.message_id = $3
				or message.provider_message_id = $3
				or message.client_message_id = $3
			  )
			order by message.id
			limit 2
		), locked_conversation as materialized (
			select target.id as target_id, conversation.id, conversation.lead_id,
			       conversation.is_group, conversation.retired_at, conversation.created_at, conversation.unlinked_retention_v1
			from target_identity as target
			join public.whatsapp_conversations as conversation
			  on conversation.id = target.conversation_id
			where conversation.organization_id = $1::uuid
			  and conversation.session_id = $2::uuid
			order by conversation.id, target.id
			for no key update of conversation
		)
		select
			message.id::text,
			message.conversation_id::text,
			coalesce(message.lead_id::text, ''),
			coalesce(message.message_id, ''),
			coalesce(message.provider_message_id, ''),
			coalesce(message.client_message_id, ''),
			message.sent_at,
			coalesce(message.capture_state, 'captured'),
			message.lead_id is null
			  and conversation.lead_id is null
			  and not coalesce(conversation.is_group, false)
			  and (
			    conversation.retired_at is not null
			    or (conversation.unlinked_retention_v1 and conversation.created_at <= clock_timestamp() - interval '7 days')
			    or message.unlinked_retention_scrubbed_at is not null
			  )
		from target_identity as target
		join locked_conversation as conversation
		  on conversation.target_id = target.id
		 and conversation.id = target.conversation_id
		join public.whatsapp_messages as message
		  on message.id = target.id
		 and message.conversation_id = conversation.id
		where message.organization_id = $1::uuid
		  and message.session_id = $2::uuid
		  and (
			message.message_id = $3
			or message.provider_message_id = $3
			or message.client_message_id = $3
		  )
		order by message.id
		for update of message
	`, session.OrganizationID, session.ID, providerIdentity)
	if err != nil {
		return nativeEvolutionLockedMessageTarget{}, err
	}
	defer rows.Close()

	targets := make([]nativeEvolutionLockedMessageTarget, 0, 2)
	for rows.Next() {
		var target nativeEvolutionLockedMessageTarget
		if err := rows.Scan(
			&target.ID,
			&target.ConversationID,
			&target.LeadID,
			&target.MessageID,
			&target.ProviderMessageID,
			&target.ClientMessageID,
			&target.SentAt,
			&target.CaptureState,
			&target.ExpiredUnlinked,
		); err != nil {
			return nativeEvolutionLockedMessageTarget{}, err
		}
		target.CanonicalProviderID = nativeCanonicalProviderIdentity(target.ProviderMessageID, target.MessageID)
		targets = append(targets, target)
	}
	if err := rows.Err(); err != nil {
		return nativeEvolutionLockedMessageTarget{}, err
	}
	if len(targets) == 0 {
		return nativeEvolutionLockedMessageTarget{}, pgx.ErrNoRows
	}
	if len(targets) != 1 || targets[0].CanonicalProviderID != strings.TrimSpace(providerIdentity) {
		return nativeEvolutionLockedMessageTarget{}, fmt.Errorf(
			"%w: provider identity %q matched %d logical messages",
			errNativeEvolutionTransportIdentityConflict,
			strings.TrimSpace(providerIdentity),
			len(targets),
		)
	}
	return targets[0], nil
}

func processNativeEvolutionDeletion(ctx context.Context, tx pgx.Tx, session nativeEvolutionSession, message nativeEvolutionMessage) error {
	target, err := lockNativeEvolutionMessageTarget(
		ctx,
		tx,
		session,
		message.DeletionTargetID,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return fmt.Errorf("deletion target %s not found yet", message.DeletionTargetID)
	}
	if err != nil {
		return err
	}
	// The retention scrub keeps provider identity as a tombstone. A late delete
	// must not append metadata or restore the preview on that expired epoch.
	if target.ExpiredUnlinked {
		return nil
	}
	tag, err := tx.Exec(ctx, `
			update public.whatsapp_messages
		set content = case when capture_state = 'suppressed' then null else 'Esta mensagem foi apagada' end,
		    message_type = 'deleted',
		    media_url = null,
		    media_storage_path = null,
		    media_status = null,
		    media_error = null,
		    media_mime_type = null,
		    media_size = null,
		    metadata = coalesce(metadata, '{}'::jsonb) || jsonb_build_object(
		      'deleted', true,
		      'deleted_at', coalesce(metadata->>'deleted_at', now()::text),
		      'deletion_event_id', $4
			    ),
			    updated_at = now()
			where organization_id = $1::uuid
			  and session_id = $2::uuid
			  and id = $3::uuid
			  and conversation_id = $5::uuid
			  and lead_id is not distinct from nullif($6, '')::uuid
			  and coalesce(message_id, '') = $7
			  and coalesce(provider_message_id, '') = $8
			  and coalesce(client_message_id, '') = $9
		`, session.OrganizationID, session.ID, target.ID, message.ProviderMessageID,
		target.ConversationID, target.LeadID, target.MessageID, target.ProviderMessageID, target.ClientMessageID)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return fmt.Errorf("%w: deletion target changed after lock", errNativeEvolutionTransportIdentityConflict)
	}
	if target.CaptureState != "suppressed" && target.SentAt != nil {
		if _, err := tx.Exec(ctx, `
			update public.whatsapp_conversations
			set last_message = 'Esta mensagem foi apagada',
			    last_message_preview = 'Esta mensagem foi apagada',
			    updated_at = now()
				where organization_id = $1::uuid and session_id = $2::uuid and id = $3::uuid
				  and last_message_at = $4::timestamptz
				  and lead_id is not distinct from nullif($5, '')::uuid
			`, session.OrganizationID, session.ID, target.ConversationID, *target.SentAt, target.LeadID); err != nil {
			return err
		}
	}
	return nil
}

func processNativeEvolutionReaction(ctx context.Context, tx pgx.Tx, session nativeEvolutionSession, message nativeEvolutionMessage, inboxAcceptedAt time.Time, routingSnapshot *nativeIngressRoutingSnapshot) error {
	actorJID := normalizeRemoteAlias(message.SenderJID)
	if message.FromMe {
		var valid bool
		actorJID, valid = canonicalWhatsAppSelfJID(message.SenderJID)
		if !valid {
			actorJID, valid = canonicalWhatsAppSelfJID(session.PhoneNumber)
		}
		if !valid {
			return errors.New("outbound reaction actor identity is unavailable")
		}
	} else {
		actorJID = firstNonEmpty(actorJID, message.RemoteJID)
	}
	epoch := -1
	inboxEventKey := ""
	ingressSequence := int64(0)
	if routingSnapshot != nil {
		epoch = routingSnapshot.ProcessingEpoch
		inboxEventKey = routingSnapshot.InboxEventKey
		ingressSequence = routingSnapshot.IngressSequence
	}
	var result string
	err := tx.QueryRow(ctx, `
		select public.apply_whatsapp_provider_reaction(
		  $1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8,
		  $9::timestamptz, $10, $11, $12::bigint, null::uuid, $13
		)::text
	`, session.OrganizationID, session.ID, message.ProviderMessageID,
		message.ReactionTargetID, actorJID, message.SenderName, message.FromMe,
		message.ReactionEmoji, message.SentAt, inboxEventKey, epoch, ingressSequence, whatsappWebhookWorkerID).Scan(&result)
	if err != nil && (strings.Contains(err.Error(), "whatsapp_reaction_target_identity_conflict") ||
		strings.Contains(err.Error(), "whatsapp_reaction_event_identity_conflict")) {
		return fmt.Errorf("%w: %v", errNativeEvolutionTransportIdentityConflict, err)
	}
	return err
}

type nativeStatusTransportTarget struct {
	MessageRowID            string
	ConversationID          string
	LeadID                  string
	MessageID               string
	ProviderMessageID       string
	ClientMessageID         string
	MessageStatus           string
	OutboxID                string
	OutboxMessageRowID      string
	OutboxConversationID    string
	OutboxProviderMessageID string
	OutboxClientMessageID   string
	OutboxStatus            string
}

func (target nativeStatusTransportTarget) matches(identity string) bool {
	identity = strings.TrimSpace(identity)
	return identity != "" && (target.MessageID == identity ||
		target.ProviderMessageID == identity ||
		target.ClientMessageID == identity ||
		target.OutboxProviderMessageID == identity ||
		target.OutboxClientMessageID == identity)
}

func (target nativeStatusTransportTarget) validateCanonicalIdentity(identity string) error {
	identity = strings.TrimSpace(identity)
	canonicalProviderID := nativeCanonicalProviderIdentity(target.ProviderMessageID, target.MessageID)
	if canonicalProviderID == "" || canonicalProviderID != identity {
		return fmt.Errorf(
			"%w: receipt identity %q is not the canonical provider identity for message %s",
			errNativeEvolutionTransportIdentityConflict,
			identity,
			target.MessageRowID,
		)
	}
	if target.OutboxID == "" {
		return nil
	}
	if target.OutboxMessageRowID != target.MessageRowID ||
		target.OutboxConversationID != target.ConversationID ||
		target.OutboxClientMessageID != target.ClientMessageID ||
		(target.OutboxProviderMessageID != "" && target.OutboxProviderMessageID != canonicalProviderID) {
		return fmt.Errorf(
			"%w: receipt identity %q resolved to an incoherent outbox/message pair",
			errNativeEvolutionTransportIdentityConflict,
			identity,
		)
	}
	return nil
}

func loadNativeStatusTransportTargets(
	ctx context.Context,
	tx pgx.Tx,
	session nativeEvolutionSession,
	messageIDs []string,
) ([]nativeStatusTransportTarget, error) {
	messageIDs = uniqueStrings(messageIDs...)
	if len(messageIDs) == 0 {
		return nil, nil
	}
	rows, err := tx.Query(ctx, `
		select
		  message.id::text,
		  message.conversation_id::text,
		  coalesce(message.lead_id::text, ''),
		  coalesce(message.message_id, ''),
		  coalesce(message.provider_message_id, ''),
		  coalesce(message.client_message_id, ''),
		  message.status,
		  coalesce(outbox.id::text, ''),
		  coalesce(outbox.message_id::text, ''),
		  coalesce(outbox.conversation_id::text, ''),
		  coalesce(outbox.provider_message_id, ''),
		  coalesce(outbox.client_message_id, ''),
		  coalesce(outbox.status, '')
		from public.whatsapp_messages as message
		left join public.whatsapp_outbox as outbox
		  on outbox.organization_id = message.organization_id
		 and outbox.session_id = message.session_id
		 and outbox.message_id = message.id
		where message.organization_id = $1::uuid
		  and message.session_id = $2::uuid
		  and (
		    message.message_id = any($3::text[])
		    or message.provider_message_id = any($3::text[])
		    or message.client_message_id = any($3::text[])
		    or outbox.provider_message_id = any($3::text[])
		    or outbox.client_message_id = any($3::text[])
		  )
		order by message.id, outbox.id
	`, session.OrganizationID, session.ID, messageIDs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	targets := make([]nativeStatusTransportTarget, 0)
	for rows.Next() {
		var target nativeStatusTransportTarget
		if err := rows.Scan(
			&target.MessageRowID,
			&target.ConversationID,
			&target.LeadID,
			&target.MessageID,
			&target.ProviderMessageID,
			&target.ClientMessageID,
			&target.MessageStatus,
			&target.OutboxID,
			&target.OutboxMessageRowID,
			&target.OutboxConversationID,
			&target.OutboxProviderMessageID,
			&target.OutboxClientMessageID,
			&target.OutboxStatus,
		); err != nil {
			return nil, err
		}
		targets = append(targets, target)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return targets, nil
}

func resolveNativeStatusTransportTargets(
	messageIDs []string,
	candidates []nativeStatusTransportTarget,
) ([]nativeStatusTransportTarget, map[string]bool, error) {
	resolved := make([]nativeStatusTransportTarget, 0)
	resolvedRows := map[string]struct{}{}
	matched := map[string]bool{}
	for _, identity := range uniqueStrings(messageIDs...) {
		identityMatches := make([]nativeStatusTransportTarget, 0, 2)
		for _, candidate := range candidates {
			if candidate.matches(identity) {
				identityMatches = append(identityMatches, candidate)
			}
		}
		if len(identityMatches) == 0 {
			continue
		}
		if len(identityMatches) != 1 {
			return nil, nil, fmt.Errorf(
				"%w: receipt identity %q matched %d logical messages",
				errNativeEvolutionTransportIdentityConflict,
				identity,
				len(identityMatches),
			)
		}
		target := identityMatches[0]
		if err := target.validateCanonicalIdentity(identity); err != nil {
			return nil, nil, err
		}
		matched[identity] = true
		if _, alreadyResolved := resolvedRows[target.MessageRowID]; alreadyResolved {
			continue
		}
		resolvedRows[target.MessageRowID] = struct{}{}
		resolved = append(resolved, target)
	}
	return resolved, matched, nil
}

func (repo Repository) processNativeEvolutionStatuses(ctx context.Context, item pendingEvolutionWebhook, statuses []nativeEvolutionStatus) error {
	ctx, cancel := context.WithTimeout(ctx, nativeWebhookItemTimeout)
	defer cancel()
	tx, err := repo.beginNativeWebhookTx(ctx)
	if err != nil {
		return err
	}
	defer rollbackWebhookTx(tx)
	session, err := loadNativeEvolutionSession(ctx, tx, item)
	if err != nil {
		return err
	}
	confirmedGeneration := automationReplyIngressState(item.Payload).Generation
	receiptMessageIDs := make([]string, 0)
	for _, receipt := range statuses {
		receiptMessageIDs = append(receiptMessageIDs, receipt.MessageIDs...)
	}
	// Lock the complete batch once in canonical row order. Per-receipt locking
	// can deadlock when equivalent provider batches arrive in reverse order.
	if err := lockNativeStatusTransportRows(ctx, tx, session, receiptMessageIDs); err != nil {
		return err
	}
	failedOutboxIDs := make([]string, 0)
	failedOutboxSeen := map[string]struct{}{}
	unresolvedIDs := map[string]struct{}{}
	for _, receipt := range statuses {
		// Repeat the canonical outbox -> message acquisition order inside each
		// READ COMMITTED receipt. Rows inserted after the batch pre-lock are then
		// still acquired in the same order as outbox completion/finalization.
		if err := lockNativeStatusTransportRows(ctx, tx, session, receipt.MessageIDs); err != nil {
			return err
		}
		candidates, err := loadNativeStatusTransportTargets(ctx, tx, session, receipt.MessageIDs)
		if err != nil {
			return err
		}
		targets, matched, err := resolveNativeStatusTransportTargets(receipt.MessageIDs, candidates)
		if err != nil {
			return err
		}
		for _, target := range targets {
			status := nativeMonotonicStatus(target.MessageStatus, receipt.Status)
			tag, err := tx.Exec(ctx, `
				update public.whatsapp_messages
				set status = $4,
				    delivered_at = case when $4 = 'delivered' then coalesce(delivered_at, $5) else delivered_at end,
				    read_at = case when $4 = 'read' then coalesce(read_at, $5) else read_at end,
				    updated_at = now()
				where organization_id = $1::uuid
				  and session_id = $2::uuid
				  and id = $3::uuid
				  and conversation_id = $6::uuid
				  and lead_id is not distinct from nullif($7, '')::uuid
				  and coalesce(message_id, '') = $8
				  and coalesce(provider_message_id, '') = $9
				  and coalesce(client_message_id, '') = $10
			`, session.OrganizationID, session.ID, target.MessageRowID, status, receipt.OccurredAt,
				target.ConversationID, target.LeadID, target.MessageID, target.ProviderMessageID, target.ClientMessageID)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return fmt.Errorf("%w: status message target changed after lock", errNativeEvolutionTransportIdentityConflict)
			}
			if target.OutboxID == "" {
				continue
			}

			outboxStatus := nativeMonotonicOutboxStatus(target.OutboxStatus, receipt.Status)
			tag, err = tx.Exec(ctx, `
				update public.whatsapp_outbox
				set status = $4,
				    sent_at = case when $4 = 'sent' then coalesce(sent_at, $5) else sent_at end,
				    delivered_at = case when $4 = 'delivered' then coalesce(delivered_at, $5) else delivered_at end,
				    read_at = case when $4 = 'read' then coalesce(read_at, $5) else read_at end,
				    failed_at = case when $4 = 'failed' then coalesce(failed_at, $5) else failed_at end,
				    last_error = case
				      when $4 = 'failed' then nullif($6, '')
				      when $4 in ('sent', 'delivered', 'read') then null
				      else last_error
				    end,
				    locked_at = case when $4 in ('sent', 'delivered', 'read', 'failed') then null else locked_at end,
				    locked_by = case when $4 in ('sent', 'delivered', 'read', 'failed') then null else locked_by end,
				    updated_at = now()
				where organization_id = $1::uuid
				  and session_id = $2::uuid
				  and id = $3::uuid
				  and message_id = $7::uuid
				  and conversation_id = $8::uuid
				  and coalesce(provider_message_id, '') = $9
				  and client_message_id = $10
			`, session.OrganizationID, session.ID, target.OutboxID, outboxStatus, receipt.OccurredAt, receipt.Error,
				target.OutboxMessageRowID, target.OutboxConversationID,
				target.OutboxProviderMessageID, target.OutboxClientMessageID)
			if err != nil {
				return err
			}
			if tag.RowsAffected() != 1 {
				return fmt.Errorf("%w: status outbox target changed after lock", errNativeEvolutionTransportIdentityConflict)
			}
			switch receipt.Status {
			case "sent", "delivered", "read":
				if err := acceptWhatsAppAutomationReplyStart(ctx, tx, session.OrganizationID, session.ID,
					target.OutboxConversationID, target.OutboxID, target.OutboxProviderMessageID, confirmedGeneration); err != nil {
					return err
				}
				if !receipt.ProviderTimestampMissing {
					if err := recordWhatsAppAutomationProviderSendTime(ctx, tx, session, target.OutboxConversationID,
						target.OutboxProviderMessageID, confirmedGeneration, receipt.OccurredAt, item.CreatedAt); err != nil {
						return err
					}
				}
			}
			if outboxStatus == "failed" {
				if _, alreadyQueued := failedOutboxSeen[target.OutboxID]; !alreadyQueued {
					failedOutboxSeen[target.OutboxID] = struct{}{}
					failedOutboxIDs = append(failedOutboxIDs, target.OutboxID)
				}
			}
		}

		notificationReceipt := receipt
		notificationReceipt.MessageIDs = make([]string, 0, len(receipt.MessageIDs))
		for _, id := range receipt.MessageIDs {
			if !matched[id] {
				notificationReceipt.MessageIDs = append(notificationReceipt.MessageIDs, id)
			}
		}
		if len(notificationReceipt.MessageIDs) > 0 {
			notificationMatches, err := reconcileNativeNotificationWhatsAppReceipt(
				ctx,
				tx,
				session.OrganizationID,
				session.ID,
				notificationReceipt,
			)
			if err != nil {
				return err
			}
			for id := range notificationMatches {
				matched[id] = true
			}
		}

		missing := []string{}
		for _, id := range receipt.MessageIDs {
			if !matched[id] {
				missing = append(missing, id)
			}
		}
		if len(missing) > 0 {
			for _, id := range missing {
				unresolvedIDs[id] = struct{}{}
			}
		}
	}
	for _, outboxID := range failedOutboxIDs {
		if err := repo.syncTerminalWhatsAppOutboxFailures(ctx, tx, outboxID); err != nil {
			return err
		}
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	if len(unresolvedIDs) > 0 {
		// Regra de produto (11/11/2026): um recibo sem alvo nunca bloqueia a
		// fila da sessao. Os alvos conhecidos ja foram confirmados acima; os
		// ausentes sao descartados para a conversa seguir, em vez de reter o
		// lote em retry ate virar barreira do numero.
		slog.Warn("whatsapp receipt targets missing; dropping batch remainder",
			"count", len(unresolvedIDs), "session_id", session.ID)
		return nil
	}
	return nil
}

func reconcileNativeNotificationWhatsAppReceipt(
	ctx context.Context,
	tx pgx.Tx,
	organizationID string,
	sessionID string,
	receipt nativeEvolutionStatus,
) (map[string]bool, error) {
	matched := map[string]bool{}
	status := strings.ToLower(strings.TrimSpace(receipt.Status))
	if status != "delivered" && status != "read" && status != "failed" {
		return matched, nil
	}

	for _, messageID := range receipt.MessageIDs {
		messageID = strings.TrimSpace(messageID)
		if messageID == "" {
			continue
		}
		var rawOutcome string
		if err := tx.QueryRow(ctx, `
			select public.evolution_go_reconcile_notification_receipt(
				$1::uuid,
				$2::uuid,
				$3,
				$4,
				$5::timestamptz
			)::text
		`, organizationID, sessionID, messageID, status, receipt.OccurredAt).Scan(&rawOutcome); err != nil {
			return nil, err
		}

		var result struct {
			Outcome string `json:"outcome"`
		}
		if err := json.Unmarshal([]byte(rawOutcome), &result); err != nil {
			return nil, fmt.Errorf("decode notification WhatsApp receipt outcome: %w", err)
		}
		if strings.EqualFold(strings.TrimSpace(result.Outcome), "not_found") {
			// Not-found is a pending identity, not a SQL failure. The caller commits
			// independent known receipts and keeps this batch retryable.
			continue
		}
		reconciled, err := nativeNotificationReceiptOutcomeMatched(result.Outcome)
		if err != nil {
			return nil, fmt.Errorf("notification WhatsApp receipt %s: %w", messageID, err)
		}
		if reconciled {
			matched[messageID] = true
		}
	}
	return matched, nil
}

func nativeNotificationReceiptOutcomeMatched(outcome string) (bool, error) {
	switch strings.ToLower(strings.TrimSpace(outcome)) {
	case "applied", "already_applied", "stale":
		return true, nil
	case "not_found", "ambiguous", "invalid_status":
		return false, fmt.Errorf("reconciliation rejected outcome %q", outcome)
	default:
		return false, fmt.Errorf("unexpected reconciliation outcome %q", outcome)
	}
}

func markNativeMatchedIDs(matched map[string]bool, expected []string, actual ...string) {
	for _, candidate := range actual {
		for _, id := range expected {
			if candidate != "" && candidate == id {
				matched[id] = true
			}
		}
	}
}

func nativeEvolutionPreview(message nativeEvolutionMessage) string {
	if message.Content != "" {
		return message.Content
	}
	switch message.MessageType {
	case "image":
		return "Imagem"
	case "video":
		return "Video"
	case "audio":
		return "Audio"
	case "document":
		return "Documento"
	case "sticker":
		return "Figurinha"
	default:
		return "Mensagem"
	}
}

func nativeIsMediaType(messageType string) bool {
	switch messageType {
	case "image", "video", "audio", "document", "sticker":
		return true
	default:
		return false
	}
}

func nativeIsStatusEvent(event string) bool {
	return strings.Contains(event, "status") || strings.Contains(event, "receipt") || strings.Contains(event, "ack")
}

func nativeDeferredLoggedOutState(item pendingEvolutionWebhook, payload map[string]any) (evolutionWebhookSessionState, bool) {
	if compactEvolutionWebhookControlName(nativeEvolutionEventName(payload, item.EventType)) != "loggedout" {
		return evolutionWebhookSessionState{}, false
	}
	occurredAt, providerTimestamp := evolutionWebhookEventOccurredAt(payload, item.CreatedAt)
	return evolutionWebhookSessionState{
		Handled: true, Status: "disconnected", OccurredAt: occurredAt,
		ProviderTimestamp: providerTimestamp, Rank: evolutionWebhookStateRankTerminal, EventKey: item.ID,
	}, true
}

func nativeEvolutionQRCode(payload map[string]any) string {
	return firstNonEmpty(
		firstString(payload, "qrcode", "Qrcode", "qrCode", "base64", "code"),
		firstString(payload, "data.qrcode", "data.Qrcode", "data.qrCode", "data.base64", "data.code"),
		firstString(payload, "Data.qrcode", "Data.Qrcode", "Data.qrCode", "Data.base64", "Data.code"),
	)
}

func nativeEvolutionConnectionStatus(payload map[string]any, event string) (string, bool, string) {
	data := nativeFirstMap(payload, "data", "Data")
	if len(data) == 0 {
		data = payload
	}
	state := strings.ToLower(firstNonEmpty(
		firstString(data, "state", "State", "connectionStatus", "status"),
		firstString(payload, "state", "State", "connectionStatus", "status"),
	))
	loggedIn, loggedInPresent := nativeBool(nativeFirstValue(data, "loggedIn", "LoggedIn"))
	connected, connectedPresent := nativeBool(nativeFirstValue(data, "connected", "Connected"))
	errorMessage := firstString(data, "error", "message", "reason")
	if compactEvolutionWebhookControlName(event) == "loggedout" {
		return "disconnected", true, errorMessage
	}

	if loggedInPresent && connectedPresent {
		if loggedIn && connected {
			return "connected", true, ""
		}
		if !loggedIn && connected {
			return "qr_ready", true, ""
		}
		return "disconnected", true, errorMessage
	}
	if loggedInPresent {
		if loggedIn {
			return "connected", true, ""
		}
		return "disconnected", true, errorMessage
	}
	if connectedPresent {
		if connected {
			return "connected", true, ""
		}
		return "disconnected", true, errorMessage
	}
	if state == "open" || state == "connected" {
		return "connected", true, ""
	}
	if state == "qr" || state == "qrcode" || state == "qr_ready" || state == "pairing" || state == "connecting" || nativeEvolutionQRCode(payload) != "" {
		return "qr_ready", true, ""
	}
	if strings.Contains(event, "logout") ||
		state == "close" || state == "closed" || state == "disconnected" || state == "offline" || state == "logged_out" {
		return "disconnected", true, errorMessage
	}
	if state == "error" || state == "failed" || state == "failure" {
		return "", true, firstNonEmpty(errorMessage, "Falha na conexao")
	}
	return "", false, ""
}
