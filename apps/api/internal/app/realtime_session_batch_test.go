package app

import (
	"context"
	"errors"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
)

const (
	batchTestSession = "0a110000-0000-4000-8000-000000000001"
	batchTestUser    = "0a110000-0000-4000-8000-000000000002"
	batchOtherUser   = "0a110000-0000-4000-8000-000000000003"
)

func TestRealtimeSessionBatchGuardsIdentityAndQueue(t *testing.T) {
	checker := &realtimeSessionBatch{ctx: t.Context(), pending: make(chan realtimeSessionRequest, 1)}
	if active, err := checker.IsActive(t.Context(), batchTestUser, "0a110000x0000-4000-8000-000000000001"); active || !errors.Is(err, errInvalidRealtimeSession) {
		t.Fatalf("accepted malformed session identity: active=%v err=%v", active, err)
	}
	checker.pending <- realtimeSessionRequest{}
	if active, err := checker.IsActive(t.Context(), batchTestUser, batchTestSession); active || !errors.Is(err, errRealtimeSessionQueueFull) {
		t.Fatalf("full queue did not fail closed: active=%v err=%v", active, err)
	}
}

func TestRealtimeSessionBatchGroupsExactPairsAndDeniesIncompleteResults(t *testing.T) {
	checker := &realtimeSessionBatch{ctx: t.Context()}
	request := func(user string) realtimeSessionRequest {
		var pair realtimeSessionKey
		if !parseRealtimeUUID(&pair.userID, user) || !parseRealtimeUUID(&pair.sessionID, batchTestSession) {
			t.Fatal("invalid synthetic fixture")
		}
		return realtimeSessionRequest{ctx: t.Context(), key: pair, result: make(chan realtimeSessionResult, 1)}
	}
	first, repeated, other := request(batchTestUser), request(batchTestUser), request(batchOtherUser)
	checker.query = func(_ context.Context, pairs []realtimeSessionKey) ([]bool, error) {
		if len(pairs) != 2 || pairs[0] != first.key || pairs[1] != other.key {
			t.Fatalf("batch pairs = %#v", pairs)
		}
		// The shared pool uses pgx simple protocol, which encodes arguments
		// as text with an inferred type before the SQL casts each array.
		data, err := pgtype.NewMap().Encode(0, pgtype.TextFormatCode, []pgtype.UUID{pairs[0].sessionID, pairs[1].sessionID}, nil)
		if err != nil || len(data) == 0 {
			t.Fatalf("pgx could not encode UUID array through simple protocol: %v", err)
		}
		return []bool{true, false}, nil
	}
	checker.resolve([]realtimeSessionRequest{first, repeated, other})
	for i, pending := range []realtimeSessionRequest{first, repeated, other} {
		if result := <-pending.result; result.err != nil || result.active != (i < 2) {
			t.Fatalf("pair %d had wrong decision: %+v", i, result)
		}
	}
	if stats := checker.stats(); stats["queries"] != 1 || stats["pairs"] != 2 || stats["queueFull"] != 0 {
		t.Fatalf("unexpected counters: %#v", stats)
	}

	checker.query = func(context.Context, []realtimeSessionKey) ([]bool, error) { return nil, nil }
	checker.resolve([]realtimeSessionRequest{first})
	if result := <-first.result; result.active || !errors.Is(result.err, errIncompleteSessionBatch) {
		t.Fatalf("incomplete result did not fail closed: %+v", result)
	}
}

func TestRealtimeSessionBatchDoesNotReuseInFlightDecision(t *testing.T) {
	ctx, cancel := context.WithTimeout(t.Context(), 5*time.Second)
	defer cancel()
	started := make(chan chan realtimeSessionResult, 2)
	checker := newRealtimeSessionBatch(ctx, func(ctx context.Context, pairs []realtimeSessionKey) ([]bool, error) {
		if len(pairs) != 1 {
			return nil, errIncompleteSessionBatch
		}
		reply := make(chan realtimeSessionResult, 1)
		started <- reply
		select {
		case result := <-reply:
			return []bool{result.active}, result.err
		case <-ctx.Done():
			return nil, ctx.Err()
		}
	})
	firstCtx, cancelFirst := context.WithCancel(ctx)
	defer cancelFirst()
	request := func(ctx context.Context) chan realtimeSessionResult {
		done := make(chan realtimeSessionResult, 1)
		go func() {
			active, err := checker.IsActive(ctx, batchTestUser, batchTestSession)
			done <- realtimeSessionResult{active: active, err: err}
		}()
		return done
	}
	waitForBatch := func() chan realtimeSessionResult {
		t.Helper()
		select {
		case reply := <-started:
			return reply
		case <-ctx.Done():
			t.Fatal("batch did not query before deadline")
			return nil
		}
	}

	first := request(firstCtx)
	firstReply := waitForBatch()
	second := request(ctx)
	cancelFirst()
	if result := <-first; result.active || !errors.Is(result.err, context.Canceled) {
		t.Fatalf("canceled request received a decision: %+v", result)
	}
	firstReply <- realtimeSessionResult{active: true}
	secondReply := waitForBatch()
	databaseErr := errors.New("synthetic database outage")
	secondReply <- realtimeSessionResult{active: true, err: databaseErr}
	if result := <-second; result.active || !errors.Is(result.err, databaseErr) {
		t.Fatalf("second request reused active result or failed open: %+v", result)
	}
	cancel()
	select {
	case <-checker.done:
	case <-time.After(time.Second):
		t.Fatal("batch worker did not exit on shutdown")
	}
}
