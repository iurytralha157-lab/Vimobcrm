package stagemovement

import (
	"testing"
	"time"
)

func TestSignalCounts(t *testing.T) {
	entered := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	activated := entered.Add(-time.Hour)
	at := func(offset time.Duration) time.Time { return entered.Add(offset) }
	message := func(occurred, recorded time.Duration) signalFacts {
		return signalFacts{Kind: TriggerLeadMessage, OccurredAt: at(occurred), RecordedAt: at(recorded), SourceType: "lead_action_fact", SourceID: "new"}
	}
	chain := &chainOrigin{OccurredAt: at(-20 * time.Second), RecordedAt: at(-19 * time.Second), SourceType: "lead_action_fact", SourceID: "origin"}

	cases := []struct {
		name      string
		signal    signalFacts
		activated time.Time
		chain     *chainOrigin
		want      bool
	}{
		{"after the lead arrived", message(time.Second, time.Second), activated, nil, true},
		{"recorded before the lead arrived", message(-time.Second, -time.Second), activated, nil, false},
		// WhatsApp dates messages in whole seconds on another clock.
		{"dated a moment before arrival but recorded after", message(-2*time.Second, time.Second), activated, nil, true},
		{"old message recorded late", message(-time.Hour, time.Second), activated, nil, false},
		{"recorded before the rule was turned on", message(time.Second, time.Second), at(time.Minute), nil, false},
		{"answer between the origin event and the move", message(-10*time.Second, -10*time.Second), activated, chain, true},
		{"recorded before the origin event", message(-30*time.Second, -30*time.Second), activated, chain, false},
		{"the origin event itself", signalFacts{Kind: TriggerAgentContact, OccurredAt: chain.OccurredAt, RecordedAt: chain.RecordedAt, SourceType: chain.SourceType, SourceID: chain.SourceID}, activated, chain, false},
		{"old message recorded after the origin event", message(-time.Hour, -5*time.Second), activated, chain, false},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			if got := signalCounts(tc.signal, tc.activated, entered, tc.chain); got != tc.want {
				t.Fatalf("signalCounts = %v, want %v", got, tc.want)
			}
		})
	}
}

func TestSignalRetryAtBacksOff(t *testing.T) {
	now := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	for attempt, minutes := range map[int]int{0: 1, 1: 1, 2: 2, 3: 4, 4: 8, 9: 8} {
		if got := signalRetryAt(attempt, now); got != now.Add(time.Duration(minutes)*time.Minute) {
			t.Fatalf("attempt %d retries at %s, want +%dm", attempt, got.Sub(now), minutes)
		}
	}
}

func TestCreatesCycle(t *testing.T) {
	next := map[string]string{"b": "c", "c": "d"}
	if createsCycle(next, "a", "b") {
		t.Fatal("a→b→c→d is a path, not a loop")
	}
	if !createsCycle(next, "d", "b") {
		t.Fatal("d→b→c→d comes back to d")
	}
	// A loop that already exists elsewhere must not hang the check.
	if createsCycle(map[string]string{"x": "y", "y": "x"}, "a", "x") {
		t.Fatal("a loop that does not pass through the source is not this rule's loop")
	}
}
