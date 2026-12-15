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
