package billing

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func TestBillingWorkerLanesPostgres(t *testing.T) {
	databaseURL := os.Getenv("VIMOB_BILLING_WORKER_TEST_DATABASE_URL")
	if databaseURL == "" {
		t.Skip("VIMOB_BILLING_WORKER_TEST_DATABASE_URL must point to the disposable P21 fixture")
	}
	target, err := url.Parse(databaseURL)
	if err != nil || (target.Hostname() != "127.0.0.1" && target.Hostname() != "::1") {
		t.Fatal("billing worker test requires a loopback fixture")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	defer cancel()
	postgres, err := dbpkg.NewPostgres(ctx, dbpkg.Config{
		URL: databaseURL, MaxConns: 1, HealthTimeout: time.Second,
	})
	if err != nil {
		t.Fatal(err)
	}
	defer postgres.Close()
	var disposable bool
	if err := postgres.Pool().QueryRow(ctx, `select
		to_regnamespace('vimob_p21_fixture') is not null and to_regnamespace('private') is null`,
	).Scan(&disposable); err != nil || !disposable {
		t.Fatalf("expected empty disposable fixture: %v", err)
	}
	if _, err := postgres.Pool().Exec(ctx, billingWorkerFixtureSQL); err != nil {
		t.Fatal(err)
	}

	recurrenceStarted := make(chan struct{})
	releaseRecurrence := make(chan struct{})
	slowJobStarted := make(chan struct{})
	releaseSlowJob := make(chan struct{})
	var recurrenceOnce, slowOnce sync.Once
	var notificationSuppressions atomic.Int64
	provider := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		path := request.URL.Path
		if path == "/functions/v1/asaas-card-recurrence-worker" {
			recurrenceOnce.Do(func() { close(recurrenceStarted) })
			select {
			case <-releaseRecurrence:
			case <-request.Context().Done():
				return
			}
			_, _ = io.WriteString(w, `{"claimed":1,"processed":1,"failed":0}`)
			return
		}
		if request.Method == http.MethodPut && path == "/customers/cus_11" {
			notificationSuppressions.Add(1)
			_, _ = io.WriteString(w, `{"id":"cus_11","notificationDisabled":true}`)
			return
		}
		if request.Method != http.MethodGet || !strings.HasPrefix(path, "/subscriptions/sub_") {
			t.Errorf("unexpected request to fixture: %s %s", request.Method, path)
			w.WriteHeader(http.StatusBadRequest)
			return
		}
		path = strings.TrimPrefix(path, "/subscriptions/sub_")
		label, _, hasSuffix := strings.Cut(path, "/")
		if hasSuffix {
			_, _ = fmt.Fprintf(w, `{"data":[{"id":"pay_%s","customer":"cus_%s","subscription":"sub_%s","status":"CONFIRMED","value":20,"dueDate":"2026-07-28"}]}`, label, label, label)
			return
		}
		if label == "1" {
			slowOnce.Do(func() { close(slowJobStarted) })
			select {
			case <-releaseSlowJob:
			case <-request.Context().Done():
				return
			}
		}
		_, _ = fmt.Fprintf(w, `{"id":"sub_%s","customer":"cus_%s","status":"ACTIVE","nextDueDate":"2026-08-28"}`, label, label)
	}))
	defer provider.Close()
	workerCtx, cancelWorkers := context.WithCancel(ctx)
	defer cancelWorkers()

	cfg := Config{Enabled: true, SplitWorkers: true, BaseURL: provider.URL, APIKey: "synthetic-key",
		FunctionsURL: provider.URL, FunctionsAPIKey: "synthetic-edge-key", Interval: time.Hour,
		BatchSize: 11, RequestTimeout: 8 * time.Second}
	reconciler := NewReconciler(postgres, cfg)
	done := reconciler.startLanes(workerCtx, slog.New(slog.NewTextHandler(io.Discard, nil)), 0)
	waitForSignal(t, ctx, recurrenceStarted, "recurrence start")
	waitForSignal(t, ctx, slowJobStarted, "slow reconciliation start")
	waitForBillingCondition(t, ctx, "notifications while recurrence waits", func() bool {
		return reconciler.Stats().NotificationsCreated == 1 && reconciler.Stats().Notifications.LastSuccessAt != nil
	})

	var attempts int
	if err := postgres.Pool().QueryRow(ctx, `select sum(attempts)::integer
		from private.asaas_reconciliation_jobs where provider_subscription_id in ('sub_6','sub_7','sub_8','sub_9','sub_10','sub_11')`,
	).Scan(&attempts); err != nil || attempts != 0 {
		t.Fatalf("tail leased before an executor was available: attempts=%d, err=%v", attempts, err)
	}

	// A second worker may use its own available slots while the first waits.
	cfg.BatchSize = 5
	second := NewReconciler(postgres, cfg)
	processed, err := second.ProcessBatch(ctx)
	if err != nil || processed != 5 {
		t.Fatalf("second worker processed=%d err=%v", processed, err)
	}
	close(releaseSlowJob)
	waitForBillingCondition(t, ctx, "reconciliation while recurrence waits", func() bool {
		return reconciler.Stats().Reconciliation.LastSuccessAt != nil
	})
	if reconciler.Stats().CardRecurrence.LastSuccessAt != nil {
		t.Fatal("recurrence reported success before the fixture response")
	}
	var effects int
	if err := postgres.Pool().QueryRow(ctx, `select count(*)::integer from vimob_p21_fixture.effects`).Scan(&effects); err != nil || effects != 11 {
		t.Fatalf("each synthetic snapshot should commit exactly once: effects=%d err=%v", effects, err)
	}
	if notificationSuppressions.Load() != 1 {
		t.Fatalf("exact customer suppression must run once: count=%d", notificationSuppressions.Load())
	}
	created, err := second.enqueueBillingNotifications(ctx)
	if err != nil || created != 0 {
		t.Fatalf("second worker must deduplicate notices: created=%d err=%v", created, err)
	}
	close(releaseRecurrence)
	waitForBillingCondition(t, ctx, "recurrence result", func() bool {
		return reconciler.Stats().CardRecurrence.LastSuccessAt != nil
	})
	cancelWorkers()
	waitForSignal(t, ctx, done, "worker drain")

	// An expired or reclaimed job cannot apply its fetched snapshot, retry,
	// or reset the successor's job.
	if _, err := postgres.Pool().Exec(ctx, `update private.asaas_reconciliation_jobs
		set next_attempt_at = now() where provider_subscription_id='sub_1'`); err != nil {
		t.Fatal(err)
	}
	claims, _, err := reconciler.claimJobs(ctx, 1, false)
	if err != nil || len(claims) != 1 {
		t.Fatalf("next claim: %v %v", claims, err)
	}
	old := claims[0]
	snapshot := providerSnapshot{CustomerID: "cus_1", SubscriptionID: "sub_1", PaymentID: "pay_1",
		SubscriptionStatus: "ACTIVE", PaymentStatus: "CONFIRMED", PaymentDueDate: "2026-07-28", ObservedAt: time.Now()}
	if _, err := postgres.Pool().Exec(ctx, `update private.asaas_reconciliation_jobs
		set locked_at = now() - interval '11 minutes' where provider_subscription_id='sub_1'`); err != nil {
		t.Fatal(err)
	}
	if _, err := reconciler.applyOwnedSnapshot(ctx, old, snapshot); !errors.Is(err, errReconciliationLeaseLost) {
		t.Fatalf("expired claim finalized: %v", err)
	}
	if err := reconciler.ensureCustomerNotificationsDisabled(ctx, old, "cus_elsewhere"); !errors.Is(err, errReconciliationLeaseLost) {
		t.Fatalf("stale claim authorized provider mutation: %v", err)
	}
	claims, _, err = second.claimJobs(ctx, 1, false)
	if err != nil || len(claims) != 1 || claims[0].WorkerID == old.WorkerID {
		t.Fatalf("reclaim: %v %v", claims, err)
	}
	if _, err := reconciler.failJob(ctx, old, errors.New("synthetic failure")); err != nil {
		t.Fatal(err)
	}
	if err := reconciler.releaseStaleJob(ctx, old); err != nil {
		t.Fatal(err)
	}
	if current, err := second.reconciliationJobProviderMutationAuthorized(ctx, claims[0], "cus_1", time.Second); err != nil || !current {
		t.Fatalf("old claim modified successor's ownership: %v %v", current, err)
	}
}

func waitForSignal(t *testing.T, ctx context.Context, signal <-chan struct{}, effect string) {
	t.Helper()
	select {
	case <-ctx.Done():
		t.Fatalf("await %s: %v", effect, ctx.Err())
	case <-signal:
	}
}

func waitForBillingCondition(t *testing.T, ctx context.Context, effect string, condition func() bool) {
	t.Helper()
	ticker := time.NewTicker(10 * time.Millisecond)
	defer ticker.Stop()
	for !condition() {
		select {
		case <-ctx.Done():
			t.Fatalf("await %s: %v", effect, ctx.Err())
		case <-ticker.C:
		}
	}
}

const billingWorkerFixtureSQL = `
create schema private;
create table public.organizations(id uuid primary key, is_active boolean, asaas_customer_id text, asaas_subscription_id text);
create table private.asaas_reconciliation_jobs(
  organization_id uuid primary key, provider_subscription_id text, status text, attempts int not null default 0,
  max_attempts int not null default 10, next_attempt_at timestamptz not null, locked_at timestamptz, locked_by text,
  last_error text, last_attempt_at timestamptz, updated_at timestamptz
);
create table private.billing_organization_asaas_cleanup_claims(organization_id uuid, completed_at timestamptz);
create table public.error_events(organization_id uuid, source text, severity text, fingerprint text, message text,
  category text, error_code text, component text, metadata jsonb, occurred_at timestamptz);
create table public.subscriptions(id uuid default gen_random_uuid(), organization_id uuid, provider_customer_id text,
  provider_subscription_id text, metadata jsonb, updated_at timestamptz default now());
create table vimob_p21_fixture.effects(organization_id uuid primary key);
create function private.lock_asaas_billing_resources(text,text) returns void language sql as
  $$ select pg_advisory_xact_lock(hashtext($2)) $$;
create function private.apply_asaas_billing_snapshot_with_payment(uuid,text,text,text,text,text,numeric,date,date,timestamptz,text)
returns jsonb language plpgsql as $$
begin
  insert into vimob_p21_fixture.effects values ($1);
  update private.asaas_reconciliation_jobs set status='pending', attempts=0,
    locked_by=null, locked_at=null, next_attempt_at=now()+interval '1 hour'
  where organization_id=$1;
  return '{"outcome":"applied"}'::jsonb;
end $$;
create table public.organization_members(organization_id uuid, user_id uuid, is_active boolean, deleted_at timestamptz, role text);
create table public.users(id uuid, name text, email text, whatsapp text, is_active boolean);
create table public.user_permission_overrides(organization_id uuid, user_id uuid, permission_key text, allowed boolean);
create table public.user_organization_roles(organization_id uuid, user_id uuid, role_id uuid, is_active boolean);
create table public.organization_roles(id uuid, organization_id uuid, is_active boolean);
create table public.organization_role_permissions(organization_id uuid, role_id uuid, permission_id uuid);
create table public.available_permissions(id uuid, key text);
create table public.asaas_payments(id uuid default gen_random_uuid(), organization_id uuid, asaas_payment_id text,
  billing_type text, status text, value numeric, due_date date, created_at timestamptz, updated_at timestamptz,
  bank_slip_registration_cancelled_at timestamptz, bank_slip_registration_cancelled_due_date date);
create table public.billing_payment_checkout_capabilities(payment_id uuid, organization_id uuid,
  asaas_payment_id text, checkout_token text, revoked_at timestamptz, expires_at timestamptz);
create function private.billing_payment_checkout_is_resolvable(uuid) returns boolean language sql as $$ select false $$;
create table public.notifications(organization_id uuid, user_id uuid, title text, content text, body text,
  type text, channel text, target_url text, metadata jsonb);
create unique index on public.notifications(organization_id, user_id, (metadata->>'dedupe_key'));
insert into public.organizations
select ('00000000-0000-0000-0000-' || lpad(seq::text,12,'0'))::uuid, true, 'cus_' || seq, 'sub_' || seq
from generate_series(1,11) seq;
insert into private.asaas_reconciliation_jobs(organization_id, provider_subscription_id, status, next_attempt_at)
select id, asaas_subscription_id, 'pending', now() - interval '1 minute' + substring(asaas_subscription_id from 5)::int * interval '1 second'
from public.organizations;
insert into public.subscriptions(organization_id,provider_customer_id,provider_subscription_id,metadata)
select id,asaas_customer_id,asaas_subscription_id,jsonb_build_object(
  'asaas_notifications_disabled_at',to_char(now() at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS"Z"'),
  'asaas_notifications_disabled_customer_id',asaas_customer_id) from public.organizations;
update public.subscriptions set metadata = '{}'::jsonb where provider_customer_id = 'cus_11';
insert into public.users(id,name,is_active) values ('10000000-0000-0000-0000-000000000001','Fixture user',true);
insert into public.organization_members(organization_id,user_id,is_active,role)
values ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',true,'owner');
insert into public.asaas_payments(organization_id,asaas_payment_id,billing_type,status,value,due_date,created_at,updated_at)
values ('00000000-0000-0000-0000-000000000001','pay_fixture','PIX','REFUNDED',20,current_date,now(),now());
`
