package app

import (
	"context"
	"fmt"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/health"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
)

const queueHealthSampleLimit = 1000
const queueHealthQueryTimeout = time.Second

type queueHealthQueryer interface {
	QueryRow(context.Context, string, ...any) pgx.Row
}

type queueHealthProbe struct {
	name      string
	enabled   bool
	relation  string
	createdAt string
	leaseAt   string
	active    string
	ready     string
	effectAt  string
	succeeded string
}

func workerHealthProbes(meta, whatsappInbox, whatsappOutbox, automations, publications bool) []queueHealthProbe {
	return []queueHealthProbe{
		{"meta_webhook", meta, "public.meta_webhook_events", "received_at",
			"next_retry_at - interval '5 minutes'",
			"coalesce(signature_valid, true) and (status in ('received', 'processing') or (status in ('deferred', 'failed') and next_retry_at is not null))",
			"status = 'received' or (next_retry_at <= now() and status in ('processing', 'deferred', 'failed'))",
			"processed_at", "status = 'processed'"},
		{"whatsapp_webhook", whatsappInbox, "public.whatsapp_webhook_inbox", "created_at", "locked_at",
			"status in ('pending', 'retry', 'processing')",
			"status in ('pending', 'retry') and next_attempt_at <= now()", "processed_at", "status = 'processed'"},
		{"whatsapp_outbox", whatsappOutbox, "public.whatsapp_outbox", "created_at", "locked_at",
			"status in ('pending', 'retry', 'processing')",
			"status in ('pending', 'retry') and next_attempt_at <= now()", "sent_at", "status in ('sent', 'delivered', 'read')"},
		{"automation_events", automations, "public.automation_event_outbox", "created_at", "locked_at",
			"status = 'processing' or (status in ('pending', 'failed') and attempts < max_attempts)",
			"attempts < max_attempts and available_at <= now() and (status in ('pending', 'failed') or (status = 'processing' and locked_at < now() - interval '5 minutes'))",
			"completed_at", "status = 'completed'"},
		{"property_publications", publications, "public.property_channel_publication_jobs", "created_at", "locked_at",
			"status in ('pending', 'retry', 'processing')",
			"status in ('pending', 'retry') and next_attempt_at <= now()", "completed_at", "status = 'succeeded'"},
	}
}

type queueHealthSnapshot struct {
	Name                string     `json:"name"`
	EnabledHere         bool       `json:"enabled_here"`
	Observed            bool       `json:"observed"`
	SampledActive       int        `json:"sampled_active"`
	SampleCapped        bool       `json:"sample_capped"`
	SampledRetries      int        `json:"sampled_retries"`
	SampledProcessing   int        `json:"sampled_processing"`
	OldestReadySeconds  *int64     `json:"oldest_ready_seconds"`
	OldestLeaseSeconds  *int64     `json:"oldest_sampled_lease_seconds"`
	LastRecentSuccessAt *time.Time `json:"last_recent_success_at"`
}

func (probe queueHealthProbe) SQL() string {
	// Interpolated identifiers and predicates are owned by the five static
	// probes above. Request data never reaches the query or its parameters.
	return fmt.Sprintf(`
		with sample as materialized (
			select %s as created_at, %s as lease_at, attempts, status, (%s) as ready
			from %s
			where %s
			order by ready desc nulls last, created_at asc
			limit $1
		)
		select count(*), count(*) filter (where status <> 'processing' and attempts > 0),
		       count(*) filter (where status = 'processing'),
		       extract(epoch from now() - min(created_at) filter (where ready))::bigint,
		       extract(epoch from now() - min(lease_at) filter (where status = 'processing'))::bigint,
		       (select max(%s) from %s where %s and %s >= now() - interval '24 hours')
		from sample`,
		probe.createdAt, probe.leaseAt, probe.ready, probe.relation, probe.active,
		probe.effectAt, probe.relation, probe.succeeded, probe.effectAt,
	)
}

type workerHealthHandler struct {
	token   string
	queryer queueHealthQueryer
	probes  []queueHealthProbe
	busy    chan struct{}
}

func newWorkerHealthHandler(token string, queryer queueHealthQueryer, probes []queueHealthProbe) workerHealthHandler {
	return workerHealthHandler{token: token, queryer: queryer, probes: probes, busy: make(chan struct{}, 1)}
}

func (h workerHealthHandler) serve(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	w.Header().Set("X-Vimob-Release-Sha", health.ReleaseSHA())
	if h.token == "" || h.queryer == nil {
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "worker_health_disabled", "Worker health observations are disabled.")
		return
	}
	if !hasOperationsToken(r, h.token) {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "operations_checks_unauthorized", "Invalid operations credentials.")
		return
	}
	select {
	case h.busy <- struct{}{}:
		defer func() { <-h.busy }()
	default:
		httpserver.WriteError(w, r, http.StatusTooManyRequests, "worker_health_busy", "A worker health observation is already running.")
		return
	}

	status := "observed"
	snapshots := make([]queueHealthSnapshot, 0, len(h.probes))
	for _, probe := range h.probes {
		snapshot := queueHealthSnapshot{Name: probe.name, EnabledHere: probe.enabled}
		ctx, cancel := context.WithTimeout(r.Context(), queueHealthQueryTimeout)
		err := h.queryer.QueryRow(ctx, probe.SQL(), queueHealthSampleLimit+1).Scan(
			&snapshot.SampledActive, &snapshot.SampledRetries, &snapshot.SampledProcessing,
			&snapshot.OldestReadySeconds, &snapshot.OldestLeaseSeconds, &snapshot.LastRecentSuccessAt,
		)
		cancel()
		if err != nil {
			status = "partial"
			snapshots = append(snapshots, queueHealthSnapshot{Name: probe.name, EnabledHere: probe.enabled})
			continue
		}
		snapshot.Observed = true
		snapshot.SampleCapped = snapshot.SampledActive > queueHealthSampleLimit
		snapshots = append(snapshots, snapshot)
	}

	httpserver.WriteJSON(w, http.StatusOK, struct {
		Status     string                `json:"status"`
		Release    string                `json:"release"`
		ObservedAt time.Time             `json:"observed_at"`
		Queues     []queueHealthSnapshot `json:"queues"`
	}{Status: status, Release: health.ReleaseSHA(), ObservedAt: time.Now().UTC(), Queues: snapshots})
}
