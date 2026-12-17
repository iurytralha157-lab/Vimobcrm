package leads

import (
	"context"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// The funnel pool ("bolsão do funil", pipelines.pool_enabled) takes a lead
// away from a broker who did not answer inside the funnel deadline and hands
// it to the next available member of the same queue. The check used to be an
// Edge Function (pool-checker) that nothing scheduled; this worker runs the
// same check inside the API, so no external scheduler is needed.
//
// One replica runs a cycle at a time: the cycle holds a session advisory lock
// on a dedicated connection and uses that same connection for every statement.
// The redistribution RPC is idempotent per assignment, so an overlap after a
// lost connection cannot move a lead twice.

const (
	poolCheckWorkerLockKey      = "vimob:leads:pool-check-worker"
	poolCheckWorkerFirstRun     = 20 * time.Second
	poolCheckWorkerCycleTimeout = 55 * time.Second
	poolCheckWorkerUnlockWait   = 5 * time.Second
	DefaultPoolCheckInterval    = time.Minute
	minimumPoolCheckInterval    = 15 * time.Second
)

type poolCheckCycleFunc func(ctx context.Context) (PoolCheckResult, bool, error)

// StartPoolCheckWorker runs the funnel pool check every interval until ctx
// ends. Only leads assigned at or after since are checked; a zero since means
// "from now", so a restart without POOL_CHECK_WORKER_SINCE never reaches back
// to leads that were already waiting.
func (repo Repository) StartPoolCheckWorker(ctx context.Context, logger *slog.Logger, interval time.Duration, since time.Time) {
	if logger == nil {
		logger = slog.Default()
	}
	since = poolCheckWorkerSince(since, time.Now())
	logger.Info("lead pool check worker started", "since", since.Format(time.RFC3339), "interval", normalizePoolCheckInterval(interval).String())
	pool := repo.db.Pool()
	go runPoolCheckWorkerLoop(ctx, logger, normalizePoolCheckInterval(interval), func(ctx context.Context) (PoolCheckResult, bool, error) {
		return runLockedPoolCheckCycle(ctx, pool, since)
	})
}

func poolCheckWorkerSince(configured, now time.Time) time.Time {
	if configured.IsZero() {
		return now.UTC().Truncate(time.Millisecond)
	}
	return configured.UTC().Truncate(time.Millisecond)
}

func normalizePoolCheckInterval(interval time.Duration) time.Duration {
	if interval <= 0 {
		return DefaultPoolCheckInterval
	}
	return max(interval, minimumPoolCheckInterval)
}

func runPoolCheckWorkerLoop(ctx context.Context, logger *slog.Logger, interval time.Duration, cycle poolCheckCycleFunc) {
	timer := time.NewTimer(poolCheckWorkerFirstRun)
	defer timer.Stop()
	for {
		select {
		case <-ctx.Done():
			return
		case <-timer.C:
			runPoolCheckWorkerCycle(ctx, logger, cycle)
			timer.Reset(interval)
		}
	}
}

func runPoolCheckWorkerCycle(ctx context.Context, logger *slog.Logger, cycle poolCheckCycleFunc) {
	cycleCtx, cancel := context.WithTimeout(ctx, poolCheckWorkerCycleTimeout)
	defer cancel()
	result, ran, err := cycle(cycleCtx)
	switch {
	case err != nil && errors.Is(err, context.Canceled) && ctx.Err() != nil:
		return
	case err != nil:
		logger.Error("lead pool check worker failed", "error", err)
	case !ran:
		return
	case result.Redistributed > 0 || result.Failed > 0 || len(result.Warnings) > 0:
		logger.Info("lead pool check worker cycle",
			"redistributed", result.Redistributed,
			"warnings", len(result.Warnings),
			"skipped", result.Skipped,
			"failed", result.Failed,
		)
	}
}

func runLockedPoolCheckCycle(ctx context.Context, pool *pgxpool.Pool, since time.Time) (PoolCheckResult, bool, error) {
	connection, err := pool.Acquire(ctx)
	if err != nil {
		return PoolCheckResult{}, false, err
	}
	var locked bool
	if err := connection.QueryRow(ctx, `select pg_try_advisory_lock(hashtextextended($1, 0))`, poolCheckWorkerLockKey).Scan(&locked); err != nil {
		// The lock may exist server-side even though the answer was lost.
		closePoolCheckConnection(connection)
		return PoolCheckResult{}, false, err
	}
	if !locked {
		connection.Release()
		return PoolCheckResult{}, false, nil
	}
	defer releasePoolCheckLock(connection)

	result, err := runPoolCheckWithQueueHours(ctx, connection, time.Now, poolCheckQueueClosed(connection), since)
	return result, true, err
}

func releasePoolCheckLock(connection *pgxpool.Conn) {
	unlockCtx, cancel := context.WithTimeout(context.Background(), poolCheckWorkerUnlockWait)
	defer cancel()
	var unlocked bool
	if err := connection.QueryRow(unlockCtx, `select pg_advisory_unlock(hashtextextended($1, 0))`, poolCheckWorkerLockKey).Scan(&unlocked); err == nil && unlocked {
		connection.Release()
		return
	}
	// Unknown session state: closing the connection releases the lock.
	closePoolCheckConnection(connection)
}

func closePoolCheckConnection(connection *pgxpool.Conn) {
	closeCtx, cancel := context.WithTimeout(context.Background(), poolCheckWorkerUnlockWait)
	defer cancel()
	_ = connection.Hijack().Close(closeCtx)
}
