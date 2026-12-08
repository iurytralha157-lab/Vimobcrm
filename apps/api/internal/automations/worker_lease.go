package automations

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
)

// A statement takes the coordinator lease and releases its pool connection
// before an Edge request. The Edge owns separate durable item and step claims.
func (repo Repository) withDurableWorkerLease(
	ctx context.Context,
	name string,
	lease time.Duration,
	lockTimeout time.Duration,
	callback func(context.Context) error,
) error {
	if repo.db == nil || repo.db.Pool() == nil {
		return errors.New("postgres pool is not initialized")
	}
	queryCtx, stop := context.WithTimeout(ctx, lockTimeout)
	var token string
	err := repo.db.Pool().QueryRow(queryCtx, `
		insert into private.automation_coordinator_leases (worker, lease_token, lease_expires_at)
		values ($1, pg_catalog.gen_random_uuid(), pg_catalog.clock_timestamp() + ($2 * interval '1 millisecond'))
		on conflict (worker) do update
		set lease_token = excluded.lease_token, lease_expires_at = excluded.lease_expires_at
		where automation_coordinator_leases.lease_expires_at <= pg_catalog.clock_timestamp()
		returning lease_token::text`, name, lease.Milliseconds()).Scan(&token)
	stop()
	if errors.Is(err, pgx.ErrNoRows) {
		return errAutomationWorkerLockBusy
	}
	if err != nil {
		return err
	}

	// Keep the lease on an ambiguous response or cancellation. The Edge may
	// still be applying durable work after the Go request timed out.
	if err := callback(ctx); err != nil {
		return err
	}
	releaseCtx, stopRelease := context.WithTimeout(context.WithoutCancel(ctx), lockTimeout)
	defer stopRelease()
	_, err = repo.db.Pool().Exec(releaseCtx, `
		delete from private.automation_coordinator_leases
		where worker = $1 and lease_token = $2::uuid`, name, token)
	return err
}
