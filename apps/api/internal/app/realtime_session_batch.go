package app

import (
	"context"
	"errors"
	"strings"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

const (
	realtimeSessionBatchSize   = 256
	realtimeSessionBatchQueue  = 8192
	realtimeSessionBatchWindow = 2 * time.Millisecond
)

var (
	errRealtimeSessionQueueFull = errors.New("realtime session check queue is full")
	errIncompleteSessionBatch   = errors.New("incomplete realtime session batch result")
	errInvalidRealtimeSession   = errors.New("invalid realtime session identity")
)

type realtimeSessionKey struct {
	sessionID pgtype.UUID
	userID    pgtype.UUID
}

type realtimeSessionRequest struct {
	ctx    context.Context
	key    realtimeSessionKey
	result chan realtimeSessionResult
}

type realtimeSessionResult struct {
	active bool
	err    error
}

type realtimeSessionBatch struct {
	ctx     context.Context
	pending chan realtimeSessionRequest
	query   func(context.Context, []realtimeSessionKey) ([]bool, error)
	done    chan struct{}
	queries atomic.Uint64
	pairs   atomic.Uint64
	full    atomic.Uint64
}

func newRealtimeSessionBatch(ctx context.Context, query func(context.Context, []realtimeSessionKey) ([]bool, error)) *realtimeSessionBatch {
	checker := &realtimeSessionBatch{
		ctx: ctx, pending: make(chan realtimeSessionRequest, realtimeSessionBatchQueue),
		query: query, done: make(chan struct{}),
	}
	go checker.run()
	return checker
}

func (checker *realtimeSessionBatch) IsActive(ctx context.Context, userID, sessionID string) (bool, error) {
	var key realtimeSessionKey
	if !parseRealtimeUUID(&key.sessionID, sessionID) || !parseRealtimeUUID(&key.userID, userID) {
		return false, errInvalidRealtimeSession
	}
	if err := ctx.Err(); err != nil {
		return false, err
	}
	if err := checker.ctx.Err(); err != nil {
		return false, err
	}
	request := realtimeSessionRequest{ctx: ctx, key: key, result: make(chan realtimeSessionResult, 1)}
	select {
	case checker.pending <- request:
	default:
		checker.full.Add(1)
		return false, errRealtimeSessionQueueFull
	}

	select {
	case <-ctx.Done():
		return false, ctx.Err()
	case <-checker.ctx.Done():
		return false, checker.ctx.Err()
	case result := <-request.result:
		if err := ctx.Err(); err != nil {
			return false, err
		}
		if err := checker.ctx.Err(); err != nil {
			return false, err
		}
		return result.active, result.err
	}
}

func parseRealtimeUUID(dst *pgtype.UUID, raw string) bool {
	if err := dst.Scan(raw); err != nil {
		return false
	}
	canonical := dst.String()
	if len(raw) == 32 {
		canonical = strings.ReplaceAll(canonical, "-", "")
	}
	return strings.EqualFold(raw, canonical)
}

func (checker *realtimeSessionBatch) run() {
	defer close(checker.done)
	batch := make([]realtimeSessionRequest, 0, realtimeSessionBatchSize)
	for checker.ctx.Err() == nil {
		select {
		case <-checker.ctx.Done():
			return
		case first := <-checker.pending:
			batch = append(batch, first)
		}

		timer := time.NewTimer(realtimeSessionBatchWindow)
	collect:
		for len(batch) < realtimeSessionBatchSize {
			select {
			case <-checker.ctx.Done():
				timer.Stop()
				return
			case request := <-checker.pending:
				batch = append(batch, request)
			case <-timer.C:
				break collect
			}
		}
		timer.Stop()
		checker.resolve(batch)
		clear(batch)
		batch = batch[:0]
	}
}

func (checker *realtimeSessionBatch) resolve(batch []realtimeSessionRequest) {
	keys := make([]realtimeSessionKey, 0, len(batch))
	index := make(map[realtimeSessionKey]int, len(batch))
	for _, request := range batch {
		if request.ctx.Err() != nil {
			continue
		}
		if _, exists := index[request.key]; !exists {
			index[request.key] = len(keys)
			keys = append(keys, request.key)
		}
	}
	if len(keys) == 0 || checker.ctx.Err() != nil {
		return
	}

	// A request can participate only in a query that starts after it arrives.
	// Request cancellation is independent so one client cannot cancel peers.
	ctx, cancel := context.WithTimeout(checker.ctx, 3*time.Second)
	defer cancel()
	checker.queries.Add(1)
	checker.pairs.Add(uint64(len(keys)))
	active, err := checker.query(ctx, keys)
	if err == nil && len(active) != len(keys) {
		err = errIncompleteSessionBatch
	}
	for _, request := range batch {
		if request.ctx.Err() != nil {
			continue
		}
		i, found := index[request.key]
		request.result <- realtimeSessionResult{active: err == nil && found && active[i], err: err}
	}
}

func (checker *realtimeSessionBatch) stats() map[string]uint64 {
	return map[string]uint64{"queries": checker.queries.Load(), "pairs": checker.pairs.Load(), "queueFull": checker.full.Load()}
}
