package automations

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"testing"
	"time"

	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func TestAutomationCoordinatorLeavesSmallPoolFreeDuringEdgeAndRecoversExpiredLease(t *testing.T) {
	dsn := os.Getenv("VIMOB_AUTOMATION_COORDINATOR_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set VIMOB_AUTOMATION_COORDINATOR_TEST_DATABASE_URL for the disposable PostgreSQL fixture")
	}
	target, err := url.Parse(dsn)
	if err != nil || (target.Hostname() != "127.0.0.1" && target.Hostname() != "::1") {
		t.Fatal("automation coordinator test requires loopback")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 12*time.Second)
	defer cancel()
	db, err := dbpkg.NewPostgres(ctx, dbpkg.Config{URL: dsn, MaxConns: 1})
	if err != nil {
		t.Fatal("connect isolated automation fixture")
	}
	t.Cleanup(db.Close)
	var fixture bool
	if err := db.Pool().QueryRow(ctx, "select to_regnamespace('vimob_p13_fixture') is not null").Scan(&fixture); err != nil || !fixture {
		t.Fatal("missing disposable automation fixture marker")
	}
	const lane = "vimob:automation-worker:runtime"
	throws := errors.New("unknown local Edge response")
	started := make(chan struct{})
	allowResponse := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		close(started)
		select {
		case <-allowResponse:
			w.WriteHeader(http.StatusOK)
		case <-r.Context().Done():
		case <-ctx.Done():
		}
	}))
	defer func() {
		cancel()
		server.Close()
	}()
	repo := NewRepository(db, FunctionsConfig{ProjectURL: server.URL, APIKey: "fixture-only"}, StorageConfig{})
	waiting := make(chan error, 1)
	go func() {
		waiting <- repo.withDurableWorkerLease(ctx, lane, time.Minute, time.Second, repo.invokeRuntimeBatch)
	}()
	select {
	case <-started:
	case <-time.After(3 * time.Second):
		t.Fatal("slow Edge fixture did not receive the batch")
	}

	interactive, cancelQuery := context.WithTimeout(ctx, time.Second)
	var result int
	err = db.Pool().QueryRow(interactive, "select 1").Scan(&result)
	cancelQuery()
	if err != nil || result != 1 {
		t.Fatalf("Edge request starved the one-connection pool: %v", err)
	}
	if err := repo.withDurableWorkerLease(ctx, lane, time.Minute, time.Second, func(context.Context) error {
		t.Error("competing worker ran while the first held the lease")
		return nil
	}); !errors.Is(err, errAutomationWorkerLockBusy) {
		t.Fatalf("expected live coordinator fence, got %v", err)
	}
	close(allowResponse)
	if err := <-waiting; err != nil {
		t.Fatalf("finish the confirmed coordinator: %v", err)
	}

	if err := repo.withDurableWorkerLease(ctx, lane, time.Minute, time.Second, func(context.Context) error {
		return throws
	}); !errors.Is(err, throws) {
		t.Fatalf("unexpected ambiguous outcome: %v", err)
	}
	var firstToken string
	if err := db.Pool().QueryRow(ctx, "select lease_token::text from private.automation_coordinator_leases where worker = $1", lane).
		Scan(&firstToken); err != nil {
		t.Fatalf("unknown outcome must retain the durable claim: %v", err)
	}
	if _, err := db.Pool().Exec(ctx, "update private.automation_coordinator_leases set lease_expires_at = now() - interval '1 second' where worker = $1", lane); err != nil {
		t.Fatal(err)
	}
	if err := repo.withDurableWorkerLease(ctx, lane, time.Minute, time.Second, func(cb context.Context) error {
		var token string
		if err := db.Pool().QueryRow(cb, "select lease_token::text from private.automation_coordinator_leases where worker = $1", lane).
			Scan(&token); err != nil {
			return err
		}
		if token == firstToken {
			t.Error("recovery reused the previous fence")
		}
		return nil
	}); err != nil {
		t.Fatalf("second coordinator did not recover after expiry: %v", err)
	}
	var remaining int
	if err := db.Pool().QueryRow(ctx, "select count(*) from private.automation_coordinator_leases where worker = $1", lane).
		Scan(&remaining); err != nil || remaining != 0 {
		t.Fatalf("final coordinator lease count = %d, err = %v", remaining, err)
	}
}
