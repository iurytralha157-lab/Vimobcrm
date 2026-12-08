package billing

import (
	"context"
	"errors"
	"log/slog"
	"net/url"
	"sync"
	"sync/atomic"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

type WorkerLaneStats struct {
	LastSuccessAt   *time.Time
	ScheduleDelayMS int64
	LastDurationMS  int64
}

type workerLane struct {
	lastSuccessAt   atomic.Int64
	scheduleDelayMS atomic.Int64
	lastDurationMS  atomic.Int64
}

func (lane *workerLane) stats() WorkerLaneStats {
	stats := WorkerLaneStats{
		ScheduleDelayMS: lane.scheduleDelayMS.Load(),
		LastDurationMS:  lane.lastDurationMS.Load(),
	}
	if millis := lane.lastSuccessAt.Load(); millis != 0 {
		at := time.UnixMilli(millis).UTC()
		stats.LastSuccessAt = &at
	}
	return stats
}

type billingLaneRun struct {
	name string
	lane *workerLane
	run  func(context.Context) (int64, error)
}

func (reconciler *Reconciler) startLanes(ctx context.Context, logger *slog.Logger, initialDelay time.Duration) <-chan struct{} {
	lanes := []billingLaneRun{
		{"reconciliation", &reconciler.reconciliationLane, func(ctx context.Context) (int64, error) {
			count, err := reconciler.ProcessBatch(ctx)
			return int64(count), err
		}},
		{"card_recurrence", &reconciler.recurrenceLane, func(ctx context.Context) (int64, error) {
			count, err := reconciler.TriggerCardRecurrenceBatch(ctx)
			if err != nil && !errors.Is(err, context.Canceled) {
				reconciler.cardRecurrenceFailed.Add(1)
			}
			return int64(count), err
		}},
		{"notifications", &reconciler.notificationsLane, func(ctx context.Context) (int64, error) {
			queryCtx, cancel := context.WithTimeout(ctx, time.Minute)
			defer cancel()
			count, err := reconciler.enqueueBillingNotifications(queryCtx)
			reconciler.notificationsCreated.Add(uint64(count))
			return count, err
		}},
	}
	done := make(chan struct{})
	go func() {
		defer close(done)
		firstRun := time.Now().Add(initialDelay)
		if !reconciler.config.SplitWorkers {
			reconciler.runLanes(ctx, logger, firstRun, lanes)
			return
		}
		var workers sync.WaitGroup
		for _, lane := range lanes {
			workers.Go(func() { reconciler.runLanes(ctx, logger, firstRun, []billingLaneRun{lane}) })
		}
		workers.Wait()
	}()
	return done
}

func (reconciler *Reconciler) runLanes(ctx context.Context, logger *slog.Logger, dueAt time.Time, lanes []billingLaneRun) {
	timer := time.NewTimer(time.Until(dueAt))
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
		}
		for _, task := range lanes {
			if ctx.Err() != nil {
				return
			}
			started := time.Now()
			delay := max(0, started.Sub(dueAt).Milliseconds())
			task.lane.scheduleDelayMS.Store(delay)
			count, err := task.run(ctx)
			finished := time.Now()
			duration := finished.Sub(started).Milliseconds()
			task.lane.lastDurationMS.Store(duration)
			if ctx.Err() != nil {
				return
			}
			attributes := []any{"lane", task.name, "count", count, "duration_ms", duration, "schedule_delay_ms", delay}
			if task.name == "reconciliation" {
				attributes = append(attributes, "max_claim_wait_ms", reconciler.lastClaimWaitMS.Load(),
					"lease_lost_total", reconciler.leaseLost.Load())
			}
			if err != nil {
				logger.Warn("billing worker cycle failed", append(attributes, "error_class", reconciliationFailureClass(err))...)
				continue
			}
			task.lane.lastSuccessAt.Store(finished.UnixMilli())
			logger.Info("billing worker cycle completed", attributes...)
		}
		dueAt = time.Now().Add(reconciler.config.Interval)
		timer.Reset(time.Until(dueAt))
	}
}

func reconciliationFailureClass(err error) string {
	switch {
	case errors.Is(err, errReconciliationLeaseLost):
		return "lease_lost"
	case errors.Is(err, errRecurrenceJobsFailed):
		return "recurrence_jobs_failed"
	case errors.Is(err, context.DeadlineExceeded):
		return "deadline_exceeded"
	}
	var networkError *url.Error
	if errors.As(err, &networkError) {
		return "provider_transport"
	}
	var databaseError *pgconn.PgError
	if errors.As(err, &databaseError) {
		return "database_error"
	}
	return "billing_operation_failed"
}
