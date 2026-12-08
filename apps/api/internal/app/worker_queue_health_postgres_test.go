package app

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"testing"
	"time"

	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func TestWorkerHealthUsesCanonicalQueueColumnsPostgres(t *testing.T) {
	dsn := os.Getenv("VIMOB_WORKER_HEALTH_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set VIMOB_WORKER_HEALTH_TEST_DATABASE_URL to the disposable queues fixture")
	}
	target, err := url.Parse(dsn)
	if err != nil || (target.Hostname() != "127.0.0.1" && target.Hostname() != "::1") {
		t.Fatal("worker health test requires an isolated loopback PostgreSQL")
	}
	ctx, stop := context.WithTimeout(context.Background(), 15*time.Second)
	defer stop()
	db, err := dbpkg.NewPostgres(ctx, dbpkg.Config{URL: dsn, MaxConns: 1})
	if err != nil {
		t.Fatal("connect synthetic worker queue fixture")
	}
	t.Cleanup(db.Close)
	var marked bool
	if err := db.Pool().QueryRow(ctx, "select to_regnamespace('vimob_p07_fixture') is not null").Scan(&marked); err != nil || !marked {
		t.Fatal("missing P07 fixture marker")
	}

	if _, err := db.Pool().Exec(ctx, `
		insert into public.meta_webhook_events (page_id, status, received_at, attempts, next_retry_at, processed_at)
		values ('p07-queue-probe', 'received', now() - interval '3 minutes', 0, null, null),
		       ('p07-queue-probe', 'deferred', now() - interval '5 minutes', 1, now() + interval '2 minutes', null),
		       ('p07-queue-probe', 'processing', now() - interval '5 minutes', 2, now() + interval '2 minutes', null),
		       ('p07-queue-probe', 'processed', now() - interval '5 minutes', 1, null, now() - interval '1 minute')`); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_, _ = db.Pool().Exec(cleanup, "delete from public.meta_webhook_events where page_id = 'p07-queue-probe'")
	})
	if _, err := db.Pool().Exec(ctx, `
		insert into public.automation_event_outbox (
			organization_id, event_type, aggregate_type, aggregate_id, dedupe_key, status, attempts,
			max_attempts, available_at, created_at, locked_at
		)
		select gen_random_uuid(), 'lead_created', 'lead', gen_random_uuid(), 'p07-automation-' || label,
			status, attempts, 3, now() + due_after, now() - age, now() - lease_age
		from (values
			('retry', 'failed', 2, interval '-1 minute', interval '4 minutes', null::interval),
			('backoff', 'failed', 1, interval '1 minute', interval '10 minutes', null::interval),
			('exhausted', 'failed', 3, interval '-1 minute', interval '15 minutes', null::interval),
			('expired', 'processing', 1, interval '-1 minute', interval '6 minutes', interval '6 minutes')
		) as jobs(label, status, attempts, due_after, age, lease_age)
	`); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 3*time.Second)
		defer cancel()
		_, _ = db.Pool().Exec(cleanup, "delete from public.automation_event_outbox where dedupe_key like 'p07-automation-%'")
	})
	handler := newWorkerHealthHandler("fixture-only", db.Pool(), workerHealthProbes(true, true, true, true, true))
	request := httptest.NewRequest(http.MethodGet, "/v1/internal/operations/worker-health", nil)
	request.Header.Set(operationsTokenHeader, "fixture-only")
	response := httptest.NewRecorder()
	handler.serve(response, request.WithContext(ctx))

	var observed struct {
		Status string                `json:"status"`
		Queues []queueHealthSnapshot `json:"queues"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &observed); err != nil || response.Code != http.StatusOK ||
		observed.Status != "observed" || len(observed.Queues) != 5 {
		t.Fatalf("five real catalog queries failed: %+v err=%v", observed, err)
	}
	meta := observed.Queues[0]
	if !meta.Observed || meta.SampledActive != 3 || meta.SampledRetries != 1 || meta.SampledProcessing != 1 ||
		meta.OldestReadySeconds == nil || *meta.OldestReadySeconds < 179 || *meta.OldestReadySeconds > 182 ||
		meta.OldestLeaseSeconds == nil || *meta.OldestLeaseSeconds < 179 ||
		meta.LastRecentSuccessAt == nil {
		t.Fatalf("incorrect Meta queue observation: %#v", meta)
	}
	automations := observed.Queues[3]
	if !automations.Observed || automations.SampledActive != 3 || automations.SampledRetries != 2 ||
		automations.SampledProcessing != 1 || automations.OldestReadySeconds == nil ||
		*automations.OldestReadySeconds < 359 || *automations.OldestReadySeconds > 362 {
		t.Fatalf("incorrect automation retry and lease observation: %#v", automations)
	}
}
