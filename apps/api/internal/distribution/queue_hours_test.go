package distribution

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

type queueHoursRow struct {
	value any
	err   error
}

func (row queueHoursRow) Scan(dest ...any) error {
	if row.err != nil {
		return row.err
	}
	switch target := dest[0].(type) {
	case *bool:
		*target = row.value.(bool)
	case *[]byte:
		*target = []byte(row.value.(string))
	}
	return nil
}

type queueHoursQueryer struct {
	statements []string
	answer     func(sql string) queueHoursRow
}

func (queryer *queueHoursQueryer) QueryRow(_ context.Context, sql string, _ ...any) pgx.Row {
	queryer.statements = append(queryer.statements, sql)
	return queryer.answer(sql)
}

func resetQueueHours(t *testing.T, now func() time.Time) {
	t.Helper()
	previous := queueHours
	queueHours = &queueHoursAvailability{now: now}
	t.Cleanup(func() { queueHours = previous })
}

func TestQueueHoursGateIsUsedOnlyWhenTheDatabaseHasIt(t *testing.T) {
	clock := time.Date(2026, 12, 16, 9, 0, 0, 0, time.UTC)
	resetQueueHours(t, func() time.Time { return clock })
	present := false
	queryer := &queueHoursQueryer{answer: func(sql string) queueHoursRow {
		if sql == queueHoursAvailableSQL {
			return queueHoursRow{value: present}
		}
		return queueHoursRow{value: `{"success":false,"reason":"no_available_members","lead_id":"lead"}`}
	}}
	request := Request{OrganizationID: "org", LeadID: "lead", IdempotencyKey: "key"}

	if _, err := Distribute(context.Background(), queryer, request); err != nil {
		t.Fatal(err)
	}
	if got := queryer.statements[len(queryer.statements)-1]; got != distributeLeadSQL {
		t.Fatalf("a database without the gate must keep the plain distributor")
	}

	// The migration is applied while the API is running. The answer is not
	// asked again within the minute, and is picked up after it.
	present = true
	checks := func() int {
		count := 0
		for _, sql := range queryer.statements {
			if sql == queueHoursAvailableSQL {
				count++
			}
		}
		return count
	}
	if _, err := Distribute(context.Background(), queryer, request); err != nil {
		t.Fatal(err)
	}
	if checks() != 1 || queryer.statements[len(queryer.statements)-1] != distributeLeadSQL {
		t.Fatalf("a missing gate is looked for again only after a minute; checks=%d", checks())
	}
	clock = clock.Add(queueHoursRecheckAfter + time.Second)
	if _, err := Distribute(context.Background(), queryer, request); err != nil {
		t.Fatal(err)
	}
	if checks() != 2 || queryer.statements[len(queryer.statements)-1] != distributeLeadWithQueueHoursSQL {
		t.Fatalf("the gate must be used once the database has it; checks=%d", checks())
	}

	// Found stays found: no further checks.
	clock = clock.Add(time.Hour)
	if _, err := Distribute(context.Background(), queryer, request); err != nil {
		t.Fatal(err)
	}
	if checks() != 2 {
		t.Fatalf("a found gate is not looked for again; checks=%d", checks())
	}
}

func TestQueueHoursCheckFailureNeverBlocksDistribution(t *testing.T) {
	resetQueueHours(t, time.Now)
	queryer := &queueHoursQueryer{answer: func(sql string) queueHoursRow {
		if sql == queueHoursAvailableSQL {
			return queueHoursRow{err: errors.New("catalog unavailable")}
		}
		return queueHoursRow{value: `{"success":true,"reason":"assigned","lead_id":"lead"}`}
	}}
	result, err := Distribute(context.Background(), queryer, Request{OrganizationID: "org", LeadID: "lead", IdempotencyKey: "key"})
	if err != nil || result.Reason != "assigned" {
		t.Fatalf("result=%+v err=%v", result, err)
	}
	if queryer.statements[len(queryer.statements)-1] != distributeLeadSQL {
		t.Fatal("a failed check falls back to the plain distributor")
	}
	if available, fresh := queueHours.known(); available || fresh {
		t.Fatal("a failed check is not remembered")
	}
}

func TestGatedDistributionAsksTheGateBeforeTheDistributor(t *testing.T) {
	gate := strings.Index(distributeLeadWithQueueHoursSQL, "private.queue_hours_gate(")
	distributor := strings.Index(distributeLeadWithQueueHoursSQL, "private.distribute_lead(")
	if !strings.Contains(distributeLeadWithQueueHoursSQL, "select coalesce(") || gate < 0 || distributor < gate {
		t.Fatal("the gate must be the first COALESCE argument so a closed queue never reaches the distributor")
	}
	// Same routing guard and the same seven arguments as the plain statement.
	if !strings.Contains(distributeLeadWithQueueHoursSQL, frozenNoQueueRoundRobinID) ||
		strings.Count(distributeLeadWithQueueHoursSQL, "routing_request.round_robin_id") != 2 ||
		strings.Count(distributeLeadWithQueueHoursSQL, "$7::timestamptz") != 2 {
		t.Fatal("gate and distributor must receive the same request")
	}
}

func TestQueueHoursClosedAsksOnlyForARealQueueOnADatabaseThatHasTheGate(t *testing.T) {
	resetQueueHours(t, time.Now)
	present, closed := false, true
	queryer := &queueHoursQueryer{answer: func(sql string) queueHoursRow {
		if sql == queueHoursAvailableSQL {
			return queueHoursRow{value: present}
		}
		return queueHoursRow{value: closed}
	}}
	for _, queue := range []string{"", "  "} {
		if got, err := QueueHoursClosed(context.Background(), queryer, "org", queue, time.Time{}); err != nil || got {
			t.Fatalf("no queue is never closed: %v %v", got, err)
		}
	}
	if len(queryer.statements) != 0 {
		t.Fatal("no queue, no question")
	}
	if got, err := QueueHoursClosed(context.Background(), queryer, "org", "queue", time.Time{}); err != nil || got {
		t.Fatalf("a database without the gate never closes a queue: %v %v", got, err)
	}
	resetQueueHours(t, time.Now)
	present = true
	if got, err := QueueHoursClosed(context.Background(), queryer, "org", "queue", time.Time{}); err != nil || !got {
		t.Fatalf("closed queue: %v %v", got, err)
	}
	closed = false
	if got, err := QueueHoursClosed(context.Background(), queryer, "org", "queue", time.Now()); err != nil || got {
		t.Fatalf("open queue: %v %v", got, err)
	}
}
