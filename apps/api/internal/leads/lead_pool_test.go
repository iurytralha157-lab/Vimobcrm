package leads

import (
	"errors"
	"testing"
)

func TestQueuePoolClaimAcceptsTheLeadPoolWithoutQueue(t *testing.T) {
	revision := int64(1)
	episode := "11111111-1111-4111-8111-111111111111"
	queue := "22222222-2222-4222-8222-222222222222"
	key := "33333333-3333-4333-8333-333333333333"

	// A lead no queue serves waits without a queue: the claim names only its entry.
	input, err := ClaimQueuePoolRequest{RoundRobinID: "", EpisodeID: episode, ExpectedRevision: &revision}.validate(key)
	if err != nil || input.RoundRobinID != "" || input.EpisodeID != episode || input.ExpectedRevision != 1 || input.IdempotencyKey != key {
		t.Fatalf("claim without queue: %+v, %v", input, err)
	}
	input, err = ClaimQueuePoolRequest{RoundRobinID: queue, EpisodeID: episode, ExpectedRevision: &revision}.validate(key)
	if err != nil || input.RoundRobinID != queue {
		t.Fatalf("claim with queue: %+v, %v", input, err)
	}
	for name, request := range map[string]ClaimQueuePoolRequest{
		"malformed queue":  {RoundRobinID: "not-a-queue", EpisodeID: episode, ExpectedRevision: &revision},
		"missing entry":    {RoundRobinID: queue, EpisodeID: "", ExpectedRevision: &revision},
		"missing revision": {RoundRobinID: queue, EpisodeID: episode},
	} {
		if _, err := request.validate(key); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("%s: %v, want invalid input", name, err)
		}
	}
	if _, err := (ClaimQueuePoolRequest{RoundRobinID: "", EpisodeID: episode, ExpectedRevision: &revision}).validate(" " + key); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("padded idempotency key accepted: %v", err)
	}
}

func TestLeadPoolHidesContactUntilTheLeadIsTaken(t *testing.T) {
	phone, email := "+5561999990000", "lead@example.test"
	cases := []struct {
		name   string
		pool   *QueuePoolMetadata
		hidden bool
	}{
		{"not pooled", nil, false},
		{"pool of a queue with a calendar keeps its behavior", &QueuePoolMetadata{State: "pool_waiting", CanClaim: true}, false},
		{"person who can only take the lead", &QueuePoolMetadata{Kind: leadPoolKind, CanClaim: true}, true},
		{"person who cannot even take it", &QueuePoolMetadata{Kind: leadPoolKind}, true},
		{"administrator distributes the pool", &QueuePoolMetadata{Kind: leadPoolKind, CanClaim: true, CanAssign: true}, false},
	}
	for _, item := range cases {
		lead := Lead{Name: "Carla", Phone: phone, Email: email, QueuePool: item.pool}
		redactLeadPoolContact(&lead)
		board := PipelineBoardLead{Name: "Carla", Phone: &phone, Email: &email, QueuePool: item.pool}
		redactPipelineLeadPoolContact(&board)
		if hidden := lead.Phone == "" && lead.Email == ""; hidden != item.hidden {
			t.Fatalf("%s: lead contact hidden=%t, want %t", item.name, hidden, item.hidden)
		}
		if hidden := board.Phone == nil && board.Email == nil; hidden != item.hidden {
			t.Fatalf("%s: board contact hidden=%t, want %t", item.name, hidden, item.hidden)
		}
		if lead.Name != "Carla" || board.Name != "Carla" {
			t.Fatalf("%s: the name must stay visible", item.name)
		}
	}
}

func TestLeadPoolWarningIsPushOnlyAndBackendOwned(t *testing.T) {
	if !isLeadPoolNotification(map[string]any{"event_key": " Lead_Pool_Available "}) || isLeadPoolNotification(map[string]any{"event_key": "new_lead_received"}) {
		t.Fatal("lead pool warning not recognized by its event")
	}
	if shouldDispatchLeadWhatsAppNotification(leadPoolAvailableEvent) || shouldDispatchEmailNotification(leadPoolAvailableEvent) {
		t.Fatal("the lead pool warning must never go out by WhatsApp or e-mail")
	}
	if !shouldDispatchPushNotification(leadPoolAvailableEvent) {
		t.Fatal("the lead pool warning goes out by push")
	}
	// An organization user cannot forge it through the public notification endpoints.
	if err := validatePublicNotificationEvent(leadPoolAvailableEvent); err == nil {
		t.Fatal("the lead pool warning must be backend-owned")
	}
	// The person who takes the lead is not told that it was "transferred to you".
	if shouldInsertTransferNotification(leadPoolClaimReason) || !shouldInsertTransferNotification(leadPoolAssignmentReason) {
		t.Fatal("transfer notice: silent for a claim, sent when an administrator hands the lead over")
	}
	// A pending warning without its pool entry, or on another channel, is refused before any provider call.
	repo := Repository{}
	leadID := "44444444-4444-4444-8444-444444444444"
	for name, item := range map[string]struct {
		notification pendingNotification
		channel      string
	}{
		"whatsapp":        {pendingNotification{LeadID: &leadID, Metadata: map[string]any{"event_key": leadPoolAvailableEvent, "hold_id": leadID}}, "whatsapp"},
		"legacy dispatch": {pendingNotification{LeadID: &leadID, Metadata: map[string]any{"event_key": leadPoolAvailableEvent, "hold_id": leadID}}, ""},
		"no lead":         {pendingNotification{Metadata: map[string]any{"event_key": leadPoolAvailableEvent, "hold_id": leadID}}, "push"},
		"no entry":        {pendingNotification{LeadID: &leadID, Metadata: map[string]any{"event_key": leadPoolAvailableEvent}}, "push"},
	} {
		rejected := repo.preflightQueueNotification(t.Context(), item.notification, item.channel)
		if rejected == nil || !rejected.Permanent || rejected.Error != "queue_notification_policy_changed" {
			t.Fatalf("%s: %+v, want a permanent policy refusal", name, rejected)
		}
	}
}
