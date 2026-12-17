package roundrobin

import (
	"context"
	"errors"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

var ErrQueueDistributionPending = errors.New("queue has distribution pending")

// The caller holds the queue FOR UPDATE. Allocation takes SHARE on the same
// parent before enrollment, so the check and deletion cannot race.
func ensureQueueHasNoDistributionPending(ctx context.Context, q queryer, organizationID, queueID string) error {
	// Production databases may lag behind the repository migrations (the
	// pending-guard function arrived in 20261016171117). Calling a missing
	// function aborts the whole delete with a generic 500, so detect it first
	// and fall back to the same checks on the tables that do exist.
	var hasGuard, hasRuntime bool
	if err := q.QueryRow(ctx, `select
		pg_catalog.to_regprocedure('private.queue_has_distribution_pending(uuid,uuid)') is not null,
		pg_catalog.to_regclass('private.queue_lead_runtime') is not null`).Scan(&hasGuard, &hasRuntime); err != nil {
		return err
	}

	var pending bool
	if hasGuard {
		if err := q.QueryRow(ctx, `select private.queue_has_distribution_pending($1::uuid,$2::uuid)`, organizationID, queueID).Scan(&pending); err != nil {
			return err
		}
	} else {
		if err := q.QueryRow(ctx, `select exists(select 1 from public.lead_redistribution_jobs j
			where j.organization_id=$1::uuid and j.round_robin_id=$2::uuid and j.status in ('pending','warning_sent'))`, organizationID, queueID).Scan(&pending); err != nil {
			return err
		}
		if !pending && hasRuntime {
			if err := q.QueryRow(ctx, `select exists(select 1 from private.queue_lead_runtime r
				where r.organization_id=$1::uuid and r.round_robin_id=$2::uuid
				  and r.state in ('auto_assigned','pool_waiting','pool_ready','limit_exhausted'))`, organizationID, queueID).Scan(&pending); err != nil {
				return err
			}
		}
	}
	if pending {
		return ErrQueueDistributionPending
	}
	return nil
}

// Tombstones retain an audit identity, not an operational capability. Only an
// existing organization-wide distribution manager may inspect their history.
// Leaders retain live-queue scope; removed memberships confer no new access.
func (repo Repository) ensureRoundRobinHistoryVisible(ctx context.Context, q queryer, actor tenant.Context, queueID string) error {
	if !canManageRoundRobins(actor) {
		return repo.ensureRoundRobinVisible(ctx, q, actor, queueID)
	}
	var exists bool
	if err := q.QueryRow(ctx, `select exists(select 1 from public.round_robins where organization_id=$1::uuid and id=$2::uuid)`, actor.OrganizationID, queueID).Scan(&exists); err != nil {
		return err
	}
	if !exists {
		return ErrRoundRobinNotFound
	}
	return nil
}
