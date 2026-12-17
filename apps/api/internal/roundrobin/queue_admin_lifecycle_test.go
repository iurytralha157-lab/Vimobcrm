package roundrobin

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type lifecycleRow struct {
	values []bool
	err    error
}

func (r lifecycleRow) Scan(values ...any) error {
	if r.err != nil {
		return r.err
	}
	for i := range values {
		*values[i].(*bool) = r.values[i]
	}
	return nil
}

type lifecycleQueryer struct {
	value   bool
	err     error
	query   string
	args    []any
	queries []string
	// rows, when set, answers successive QueryRow calls in order.
	rows [][]bool
}

func (q *lifecycleQueryer) QueryRow(_ context.Context, query string, args ...any) pgx.Row {
	q.query, q.args = query, args
	q.queries = append(q.queries, query)
	if len(q.rows) > 0 {
		row := q.rows[0]
		q.rows = q.rows[1:]
		return lifecycleRow{row, q.err}
	}
	return lifecycleRow{[]bool{q.value}, q.err}
}
func (*lifecycleQueryer) Query(context.Context, string, ...any) (pgx.Rows, error) {
	panic("unexpected rows query")
}
func (*lifecycleQueryer) Exec(context.Context, string, ...any) (pgconn.CommandTag, error) {
	panic("unexpected mutation")
}

func TestQueueDeletePendingCheckPreservesScopeAndErrors(t *testing.T) {
	for _, pending := range []bool{false, true} {
		q := &lifecycleQueryer{rows: [][]bool{{true, true}, {pending}}}
		err := ensureQueueHasNoDistributionPending(context.Background(), q, "org-a", "queue-a")
		if errors.Is(err, ErrQueueDistributionPending) != pending || len(q.args) != 2 || q.args[0] != "org-a" || q.args[1] != "queue-a" {
			t.Fatalf("pending=%v err=%v args=%v", pending, err, q.args)
		}
		if !strings.Contains(q.query, "private.queue_has_distribution_pending") {
			t.Fatalf("guard function not used: %s", q.query)
		}
	}
	want := errors.New("database unavailable")
	if got := ensureQueueHasNoDistributionPending(context.Background(), &lifecycleQueryer{err: want}, "org-a", "queue-a"); !errors.Is(got, want) {
		t.Fatal(got)
	}
}

// Production can lag behind the migrations: without the guard function the
// delete must still answer (pending -> 409, free -> proceed), never a 500.
func TestQueueDeletePendingCheckWorksWithoutGuardFunction(t *testing.T) {
	cases := []struct {
		name    string
		rows    [][]bool
		pending bool
		queries int
	}{
		{"pending job", [][]bool{{false, true}, {true}}, true, 2},
		{"runtime pending", [][]bool{{false, true}, {false}, {true}}, true, 3},
		{"free queue", [][]bool{{false, true}, {false}, {false}}, false, 3},
		{"no runtime table", [][]bool{{false, false}, {false}}, false, 2},
	}
	for _, tc := range cases {
		q := &lifecycleQueryer{rows: tc.rows}
		err := ensureQueueHasNoDistributionPending(context.Background(), q, "org-a", "queue-a")
		if errors.Is(err, ErrQueueDistributionPending) != tc.pending || (err != nil && !tc.pending) {
			t.Fatalf("%s: err=%v", tc.name, err)
		}
		if len(q.queries) != tc.queries {
			t.Fatalf("%s: %d queries", tc.name, len(q.queries))
		}
		for _, query := range q.queries {
			if strings.Contains(query, "private.queue_has_distribution_pending(") && !strings.Contains(query, "to_regprocedure") {
				t.Fatalf("%s: called missing guard function", tc.name)
			}
		}
	}
}

func TestQueueHistoryTombstoneKeepsOrganizationAuthorization(t *testing.T) {
	actor := tenant.Context{OrganizationID: "org-a", IsSuperAdmin: true}
	q := &lifecycleQueryer{value: true}
	if err := (Repository{}).ensureRoundRobinHistoryVisible(context.Background(), q, actor, "queue-a"); err != nil {
		t.Fatal(err)
	}
	if len(q.args) != 2 || q.args[0] != "org-a" || strings.Contains(q.query, "deleted_at") {
		t.Fatalf("history scope = %s %v", q.query, q.args)
	}
	q.value = false
	if err := (Repository{}).ensureRoundRobinHistoryVisible(context.Background(), q, actor, "queue-b"); !errors.Is(err, ErrRoundRobinNotFound) {
		t.Fatal(err)
	}
	if err := (Repository{}).ensureRoundRobinHistoryVisible(context.Background(), q, tenant.Context{OrganizationID: "org-a"}, "queue-a"); !errors.Is(err, tenant.ErrOrganizationAccessDenied) {
		t.Fatal(err)
	}
}

func TestQueuePendingDeletionMapsGoAndSQLToConflict(t *testing.T) {
	for _, err := range []error{ErrQueueDistributionPending, &pgconn.PgError{Code: "23514", Message: "queue_distribution_pending"}} {
		recorder := httptest.NewRecorder()
		writeRoundRobinError(recorder, httptest.NewRequest(http.MethodDelete, "/", nil), err)
		if recorder.Code != http.StatusConflict || !strings.Contains(recorder.Body.String(), "round_robin_distribution_pending") {
			t.Fatalf("response = %d %s", recorder.Code, recorder.Body.String())
		}
	}
}

func TestManagedQueueCapabilityRequiresTenantAndHoldMapsToConflict(t *testing.T) {
	read := httptest.NewRecorder()
	(Handler{}).Capabilities(read, httptest.NewRequest(http.MethodGet, "/v1/round-robins/capabilities", nil))
	if read.Code != http.StatusForbidden {
		t.Fatalf("unscoped capability response = %d", read.Code)
	}

	write := httptest.NewRecorder()
	writeRoundRobinError(write, httptest.NewRequest(http.MethodPost, "/v1/round-robins", nil),
		&pgconn.PgError{Code: "23514", Message: "queue_managed_admission_on_hold"})
	if write.Code != http.StatusConflict || !strings.Contains(write.Body.String(), "queue_managed_admission_on_hold") {
		t.Fatalf("managed hold response = %d %s", write.Code, write.Body.String())
	}
}

func TestQueueHistoryHydratesOnlyTenantParticipantsOrExplicitGlobalActors(t *testing.T) {
	for _, fragment := range []string{
		"actor.organization_id = $1::uuid or actor.role = 'super_admin'",
		"actor_membership.organization_id = $1::uuid and actor_membership.user_id = actor.id",
		"subject.organization_id = $1::uuid or subject.role = 'super_admin'",
		"subject_membership.organization_id = $1::uuid and subject_membership.user_id = subject.id",
	} {
		if !strings.Contains(historyQuery, fragment) {
			t.Fatalf("missing history participant boundary %q", fragment)
		}
	}
}

// Turning a queue off must not trip the "two active brokers" redistribution rule.
func TestRedistributionCapacitySkipsInactiveQueue(t *testing.T) {
	q := &lifecycleQueryer{rows: [][]bool{{false}}}
	err := (Repository{}).validateRedistributionCapacity(context.Background(), q, "org-a", "queue-a", map[string]any{"enable_redistribution": true})
	if err != nil {
		t.Fatalf("inactive queue blocked: %v", err)
	}
	if len(q.queries) != 1 || !strings.Contains(q.query, "is_active") {
		t.Fatalf("unexpected queries: %v", q.queries)
	}
}
