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
	stages := []string{"a", "b", "c", "d", "lost"}
	path := movementMap{columns: map[string]string{"a": "b", "b": "c", "c": "d"}}
	if path.createsCycle(stages) {
		t.Fatal("a→b→c→d is a path, not a loop")
	}
	loop := movementMap{columns: map[string]string{"d": "b", "b": "c", "c": "d"}}
	if !loop.createsCycle(stages) {
		t.Fatal("d→b→c→d comes back to d")
	}
	// The rule of the pipeline answers for every column without a rule of its own.
	pipeline := movementMap{columns: map[string]string{}, pipeline: "c"}
	if pipeline.createsCycle(stages) {
		t.Fatal("every column → c, and c stays: no loop")
	}
	back := movementMap{columns: map[string]string{"c": "a"}, pipeline: "c"}
	if !back.createsCycle(stages) {
		t.Fatal("pipeline sends to c, c sends to a, and a goes back to c by the pipeline rule")
	}
	// A Won or Lost column ends the walk: no rule takes a lead out of it.
	closing := movementMap{columns: map[string]string{"c": "lost"}, pipeline: "c", closing: map[string]bool{"lost": true}}
	if closing.createsCycle(stages) {
		t.Fatal("pipeline → c → lost ends in the Lost column")
	}
	own := movementMap{columns: map[string]string{"a": "b"}, pipeline: "c"}
	if own.next("a") != "b" || own.next("b") != "c" || own.next("c") != "" {
		t.Fatal("the rule of the column comes before the rule of the pipeline")
	}
}

func TestPipelineSignalCounts(t *testing.T) {
	on := time.Date(2026, 12, 15, 12, 0, 0, 0, time.UTC)
	event := func(occurred, recorded time.Time) signalFacts {
		return signalFacts{Kind: TriggerAppointmentScheduled, OccurredAt: occurred, RecordedAt: recorded}
	}
	if !pipelineSignalCounts(event(on.Add(time.Minute), on.Add(time.Minute)), on) {
		t.Fatal("an event after the rule was turned on counts wherever the lead is")
	}
	if pipelineSignalCounts(event(on.Add(-time.Hour), on.Add(-time.Minute)), on) {
		t.Fatal("an event recorded before the rule was turned on does not count")
	}
	if pipelineSignalCounts(event(on.Add(-24*time.Hour), on.Add(time.Minute)), on) {
		t.Fatal("an old event recorded late does not count")
	}
}

func TestSilentScanBatchRespectsTheHourOfTheRule(t *testing.T) {
	for used, want := range map[int]int{0: maximumSilentMovesPerRuleHour, 40: 60, 99: 1, 100: 0, 250: 0} {
		if got := silentScanBatch(used); got != want {
			t.Fatalf("used %d: batch %d, want %d", used, got, want)
		}
	}
	if maximumSilentMovesPerRuleHour > silentLeadBatch {
		t.Fatal("the hourly limit must fit in one scan batch")
	}
}
