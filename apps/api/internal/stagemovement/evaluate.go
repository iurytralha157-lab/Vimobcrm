package stagemovement

import "time"

const (
	// A message recorded now but dated long ago (history arriving late) is not
	// something that just happened with the lead.
	staleEventTolerance = 5 * time.Minute
	// One event may walk a lead through a few columns; more than this in an
	// hour means the rules are fighting each other.
	maximumMovesPerLeadHour = 6
	maximumSignalAttempts   = 5
)

type signalFacts struct {
	Kind       string
	OccurredAt time.Time
	RecordedAt time.Time
	SourceType string
	SourceID   string
}

// chainOrigin is the event that made a rule put the lead in its current column.
type chainOrigin struct {
	OccurredAt time.Time
	RecordedAt time.Time
	SourceType string
	SourceID   string
}

// signalCounts decides whether an event belongs to the lead's current passage
// through the column. Three things must hold:
//
//   - it was recorded after the rule was turned on;
//   - it was recorded after the lead arrived (or, when a rule brought the lead
//     here, after the event that caused that move, and it is not that event);
//   - it is not an old event recorded late.
func signalCounts(signal signalFacts, activatedAt, enteredAt time.Time, chain *chainOrigin) bool {
	if signal.RecordedAt.Before(activatedAt) {
		return false
	}
	if chain != nil {
		if signal.SourceType == chain.SourceType && signal.SourceID == chain.SourceID {
			return false
		}
		return !signal.RecordedAt.Before(chain.RecordedAt) &&
			!signal.OccurredAt.Before(chain.OccurredAt.Add(-staleEventTolerance))
	}
	return !signal.RecordedAt.Before(enteredAt) &&
		!signal.OccurredAt.Before(enteredAt.Add(-staleEventTolerance))
}

// pipelineSignalCounts is the same question for a rule of the whole pipeline.
// Such a rule is about the lead wherever it is, so the column the lead is in
// (and when it arrived there) does not matter: the event must be recorded
// after the rule was turned on and must not be an old event recorded late.
func pipelineSignalCounts(signal signalFacts, activatedAt time.Time) bool {
	return !signal.RecordedAt.Before(activatedAt) &&
		!signal.OccurredAt.Before(activatedAt.Add(-staleEventTolerance))
}

// signalRetryAt spaces the attempts after an infrastructure failure:
// 1, 2, 4 and 8 minutes.
func signalRetryAt(attempt int, now time.Time) time.Time {
	if attempt < 1 {
		attempt = 1
	}
	if attempt > 4 {
		attempt = 4
	}
	return now.Add(time.Minute * time.Duration(1<<(attempt-1)))
}
