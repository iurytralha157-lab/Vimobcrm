package distribution

import (
	"context"
	"strings"
	"sync"
	"time"
)

// Queue hours ("horário da fila"): a queue with settings.distribution_hours
// only distributes inside those hours. Outside them the lead that needs an
// owner is not handed to anyone; it waits in the unassigned pool of that queue
// until someone takes it (see private.queue_hours_gate and
// private.queue_hours_closed in the unassigned lead pool migration).
//
// The database functions arrive with a migration that is applied by hand, so
// their presence is checked instead of assumed: an API that reaches a database
// without them distributes exactly as before.
const queueHoursAvailableSQL = `
	select pg_catalog.to_regprocedure('private.queue_hours_gate(uuid,uuid,text,uuid,boolean,text,timestamp with time zone)') is not null
	   and pg_catalog.to_regprocedure('private.queue_hours_closed(uuid,uuid,timestamp with time zone)') is not null`

const queueHoursClosedSQL = `select private.queue_hours_closed($1::uuid, $2::uuid, $3::timestamptz)`

// The gate answers first. NULL means "not a closed queue": COALESCE then
// evaluates the distributor, which is never called for a closed queue.
const distributeLeadWithQueueHoursSQL = `
	with routing_request as (
		select case
			when $8::boolean and $4::uuid is null
				then '` + frozenNoQueueRoundRobinID + `'::uuid
			else $4::uuid
		end as round_robin_id
		where not (
			$8::boolean
			and $4::uuid is null
			and exists (
				select 1
				from public.round_robins as queue
				where queue.organization_id = $1::uuid
				  and queue.id = '` + frozenNoQueueRoundRobinID + `'::uuid
			)
		)
	)
	select coalesce(
		private.queue_hours_gate(
			$1::uuid,
			$2::uuid,
			$3::text,
			routing_request.round_robin_id,
			$5::boolean,
			$6::text,
			$7::timestamptz
		),
		private.distribute_lead(
			$1::uuid,
			$2::uuid,
			$3::text,
			routing_request.round_robin_id,
			$5::boolean,
			$6::text,
			$7::timestamptz
		)
	)
	from routing_request`

// A missing function is looked for again after this long, so the API does not
// need a restart once the migration is applied. A found function stays found.
const queueHoursRecheckAfter = time.Minute

type queueHoursAvailability struct {
	mu        sync.Mutex
	available bool
	checkedAt time.Time
	now       func() time.Time
	override  *bool
}

var queueHours = &queueHoursAvailability{now: time.Now}

func (availability *queueHoursAvailability) known() (available bool, fresh bool) {
	availability.mu.Lock()
	defer availability.mu.Unlock()
	if availability.override != nil {
		return *availability.override, true
	}
	if availability.available {
		return true, true
	}
	return false, !availability.checkedAt.IsZero() && availability.now().Sub(availability.checkedAt) < queueHoursRecheckAfter
}

func (availability *queueHoursAvailability) record(available bool) {
	availability.mu.Lock()
	defer availability.mu.Unlock()
	availability.available = availability.available || available
	availability.checkedAt = availability.now()
}

// OverrideQueueHoursAvailability fixes the answer of QueueHoursAvailable until
// the returned function is called. It exists for tests of callers that script
// every statement they expect; production code never calls it.
func OverrideQueueHoursAvailability(available bool) (restore func()) {
	queueHours.mu.Lock()
	previous := queueHours.override
	queueHours.override = &available
	queueHours.mu.Unlock()
	return func() {
		queueHours.mu.Lock()
		queueHours.override = previous
		queueHours.mu.Unlock()
	}
}

// QueueHoursAvailable reports whether this database has the queue-hours
// functions. A failed check counts as "not available" for this call only.
func QueueHoursAvailable(ctx context.Context, queryer Queryer) bool {
	if queryer == nil {
		return false
	}
	if available, fresh := queueHours.known(); fresh {
		return available
	}
	var available bool
	if err := queryer.QueryRow(ctx, queueHoursAvailableSQL).Scan(&available); err != nil {
		return false
	}
	queueHours.record(available)
	return available
}

// QueueHoursClosed reports whether the queue is outside its own hours right
// now. Queues without hours, organizations without the unassigned pool and
// databases without the functions are never closed.
func QueueHoursClosed(ctx context.Context, queryer Queryer, organizationID, roundRobinID string, at time.Time) (bool, error) {
	organizationID, roundRobinID = strings.TrimSpace(organizationID), strings.TrimSpace(roundRobinID)
	if organizationID == "" || roundRobinID == "" || !QueueHoursAvailable(ctx, queryer) {
		return false, nil
	}
	if at.IsZero() {
		at = time.Now()
	}
	var closed bool
	if err := queryer.QueryRow(ctx, queueHoursClosedSQL, organizationID, roundRobinID, at.UTC()).Scan(&closed); err != nil {
		return false, err
	}
	return closed, nil
}

func distributeSQL(ctx context.Context, queryer Queryer) string {
	if QueueHoursAvailable(ctx, queryer) {
		return distributeLeadWithQueueHoursSQL
	}
	return distributeLeadSQL
}
