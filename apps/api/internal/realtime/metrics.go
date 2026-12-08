package realtime

import "sync/atomic"

type SessionCheckStats struct {
	Checks              uint64 `json:"checks"`
	ElapsedMicroseconds uint64 `json:"elapsedMicroseconds"`
}

type sessionCheckMetrics struct {
	checks              atomic.Uint64
	elapsedMicroseconds atomic.Uint64
}

func (metrics *sessionCheckMetrics) snapshot() SessionCheckStats {
	return SessionCheckStats{
		Checks:              metrics.checks.Load(),
		ElapsedMicroseconds: metrics.elapsedMicroseconds.Load(),
	}
}

type CursorAttemptStats struct {
	Attempts            uint64 `json:"attempts"`
	Busy                uint64 `json:"busy"`
	Errors              uint64 `json:"errors"`
	ElapsedMicroseconds uint64 `json:"elapsedMicroseconds"`
}

type cursorAttemptMetrics struct {
	attempts            atomic.Uint64
	busy                atomic.Uint64
	errors              atomic.Uint64
	elapsedMicroseconds atomic.Uint64
}

func (metrics *cursorAttemptMetrics) snapshot() CursorAttemptStats {
	return CursorAttemptStats{
		Attempts:            metrics.attempts.Load(),
		Busy:                metrics.busy.Load(),
		Errors:              metrics.errors.Load(),
		ElapsedMicroseconds: metrics.elapsedMicroseconds.Load(),
	}
}

type CursorCommand uint8

const (
	CursorLeadMutation CursorCommand = iota
	CursorMetaIntake
)

var leadMutationCursor, metaIntakeCursor cursorAttemptMetrics
