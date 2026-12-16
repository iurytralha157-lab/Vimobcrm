package leads

import (
	"context"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/distribution"
)

// The unit tests of this package script every statement they expect. They run
// as an API on a database without the queue-hours functions, which is the
// behavior from before queue hours existed.
func init() { distribution.OverrideQueueHoursAvailability(false) }

type queueHoursRow struct{ values []any }

func (row queueHoursRow) Scan(dest ...any) error {
	for index, target := range dest {
		switch typed := target.(type) {
		case *bool:
			*typed = row.values[index].(bool)
		case *string:
			*typed = row.values[index].(string)
		}
	}
	return nil
}

type queueHoursQueryer struct {
	closed     bool
	statements []string
}

func (queryer *queueHoursQueryer) QueryRow(_ context.Context, sql string, _ ...any) pgx.Row {
	queryer.statements = append(queryer.statements, sql)
	if strings.Contains(sql, "private.queue_hours_closed(") {
		return queueHoursRow{values: []any{queryer.closed}}
	}
	return queueHoursRow{values: []any{"member-1", "user-1"}}
}

func TestClosedQueueOffersNoMemberForRedistribution(t *testing.T) {
	t.Cleanup(distribution.OverrideQueueHoursAvailability(true))

	closed := &queueHoursQueryer{closed: true}
	selection, reason, err := Repository{}.selectRoundRobinMemberForRedistribution(context.Background(), closed, "org", "lead", "queue", "", "")
	if err != nil || selection.UserID != "" || reason != "no_next_member" {
		t.Fatalf("selection=%+v reason=%q err=%v", selection, reason, err)
	}
	if len(closed.statements) != 1 {
		t.Fatalf("a closed queue must not even preview a recipient: %d statements", len(closed.statements))
	}

	open := &queueHoursQueryer{}
	selection, reason, err = Repository{}.selectRoundRobinMemberForRedistribution(context.Background(), open, "org", "lead", "queue", "", "")
	if err != nil || selection.UserID != "user-1" || selection.MemberID != "member-1" || reason != "" {
		t.Fatalf("selection=%+v reason=%q err=%v", selection, reason, err)
	}
	if len(open.statements) != 2 || !strings.Contains(open.statements[1], "preview_round_robin_redistribution_candidate") {
		t.Fatalf("an open queue previews its next recipient as before: %v", len(open.statements))
	}
}
