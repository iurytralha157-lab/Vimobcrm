package leads

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"
)

func TestNormalizePoolCheckInterval(t *testing.T) {
	for _, tc := range []struct {
		in, want time.Duration
	}{
		{0, DefaultPoolCheckInterval},
		{-time.Second, DefaultPoolCheckInterval},
		{time.Second, minimumPoolCheckInterval},
		{2 * time.Minute, 2 * time.Minute},
	} {
		if got := normalizePoolCheckInterval(tc.in); got != tc.want {
			t.Fatalf("normalizePoolCheckInterval(%v) = %v, want %v", tc.in, got, tc.want)
		}
	}
}

func TestPoolCheckWorkerCycleLogsOnlyUsefulOutcomes(t *testing.T) {
	cases := []struct {
		name   string
		result PoolCheckResult
		ran    bool
		err    error
		want   string
	}{
		{"another replica holds the lock", PoolCheckResult{}, false, nil, ""},
		{"nothing to do", PoolCheckResult{Success: true}, true, nil, ""},
		{"redistributed", PoolCheckResult{Success: true, Redistributed: 2}, true, nil, "redistributed=2"},
		{"failure", PoolCheckResult{}, true, errors.New("boom"), "lead pool check worker failed"},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			var out bytes.Buffer
			logger := slog.New(slog.NewTextHandler(&out, nil))
			runPoolCheckWorkerCycle(context.Background(), logger, func(ctx context.Context) (PoolCheckResult, bool, error) {
				if _, ok := ctx.Deadline(); !ok {
					t.Fatal("cycle must run with a deadline")
				}
				return tc.result, tc.ran, tc.err
			})
			if tc.want == "" && out.Len() != 0 {
				t.Fatalf("unexpected log: %s", out.String())
			}
			if tc.want != "" && !strings.Contains(out.String(), tc.want) {
				t.Fatalf("log %q does not contain %q", out.String(), tc.want)
			}
		})
	}
}

func TestPoolCheckWorkerLoopStopsWithContext(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() {
		runPoolCheckWorkerLoop(ctx, slog.Default(), time.Minute, func(context.Context) (PoolCheckResult, bool, error) {
			t.Error("cycle must not run before the first delay")
			return PoolCheckResult{}, false, nil
		})
		close(done)
	}()
	cancel()
	select {
	case <-done:
	case <-time.After(time.Second):
		t.Fatal("worker loop did not stop")
	}
}

func TestPoolCheckSkipsRedistributionWhileQueueIsClosed(t *testing.T) {
	candidate := poolCheckCandidate{LeadID: "lead-1", RoundRobinID: "queue-1"}
	closed := func(context.Context, string, string, time.Time) (bool, error) { return true, nil }
	attempt := poolCheckGateAttempt(context.Background(), "org-1", candidate, time.Now(), closed)
	if attempt == nil || !attempt.Skipped || attempt.Error != "queue_closed" {
		t.Fatalf("closed queue attempt = %+v", attempt)
	}
	failing := func(context.Context, string, string, time.Time) (bool, error) { return false, errors.New("db") }
	attempt = poolCheckGateAttempt(context.Background(), "org-1", candidate, time.Now(), failing)
	if attempt == nil || attempt.Skipped || attempt.Success || attempt.Error != "pool_queue_hours_check_failed" {
		t.Fatalf("failed gate attempt = %+v", attempt)
	}
	open := func(context.Context, string, string, time.Time) (bool, error) { return false, nil }
	if attempt := poolCheckGateAttempt(context.Background(), "org-1", candidate, time.Now(), open); attempt != nil {
		t.Fatalf("open queue must reach the redistribution, got %+v", attempt)
	}
	if attempt := poolCheckGateAttempt(context.Background(), "org-1", candidate, time.Now(), nil); attempt != nil {
		t.Fatalf("no gate must reach the redistribution, got %+v", attempt)
	}
}

func TestPoolCheckOnlyReachesLeadsAfterTheWorkerStarts(t *testing.T) {
	activation := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	since := time.Date(2026, 12, 17, 14, 0, 0, 0, time.UTC)
	if got := poolCheckActivationFloor(activation, since); !got.Equal(since) {
		t.Fatalf("floor = %v, want %v", got, since)
	}
	later := time.Date(2026, 12, 18, 0, 0, 0, 0, time.UTC)
	if got := poolCheckActivationFloor(later, since); !got.Equal(later) {
		t.Fatalf("a later funnel activation must win, got %v", got)
	}
	if got := poolCheckActivationFloor(activation, time.Time{}); !got.Equal(activation) {
		t.Fatalf("no floor must keep the activation, got %v", got)
	}
	now := time.Date(2026, 12, 17, 15, 0, 0, 123456789, time.UTC)
	if got := poolCheckWorkerSince(time.Time{}, now); !got.Equal(now.Truncate(time.Millisecond)) {
		t.Fatalf("empty since must mean now, got %v", got)
	}
	if got := poolCheckWorkerSince(since, now); !got.Equal(since) {
		t.Fatalf("configured since must win, got %v", got)
	}
}
