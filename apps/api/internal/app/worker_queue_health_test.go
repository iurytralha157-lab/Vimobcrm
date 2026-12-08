package app

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
)

type healthQuery func(context.Context, string, ...any) pgx.Row

func (q healthQuery) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	return q(ctx, sql, args...)
}

type healthRow func(...any) error

func (r healthRow) Scan(fields ...any) error {
	return r(fields...)
}

func TestWorkerHealthProducesPrivateBoundedObservations(t *testing.T) {
	queries := 0
	probes := workerHealthProbes(true, true, true, true, false)
	handler := newWorkerHealthHandler("local-token", healthQuery(func(ctx context.Context, sql string, args ...any) pgx.Row {
		queries++
		deadline, ok := ctx.Deadline()
		if !ok || time.Until(deadline) > queueHealthQueryTimeout || len(args) != 1 || args[0] != queueHealthSampleLimit+1 {
			t.Fatal("unbounded worker queue observation")
		}
		if strings.Contains(sql, "public.automation_event_outbox") {
			return healthRow(func(...any) error { return errors.New("private driver message") })
		}
		return healthRow(func(fields ...any) error {
			*fields[0].(*int) = queueHealthSampleLimit + 1
			*fields[1].(*int) = 3
			*fields[2].(*int) = 4
			oldest := int64(130)
			*fields[3].(**int64) = &oldest
			return nil
		})
	}), probes)

	call := func(token string) *httptest.ResponseRecorder {
		t.Helper()
		request := httptest.NewRequest(http.MethodGet, "/v1/internal/operations/worker-health", nil)
		if token != "" {
			request.Header.Set(operationsTokenHeader, token)
		}
		response := httptest.NewRecorder()
		handler.serve(response, request)
		return response
	}
	for _, token := range []string{"", "wrong"} {
		if response := call(token); response.Code != http.StatusUnauthorized || queries != 0 {
			t.Fatalf("unauthorized request reached the catalog: %d %d", response.Code, queries)
		}
	}

	handler.busy <- struct{}{}
	if response := call("local-token"); response.Code != http.StatusTooManyRequests || queries != 0 {
		t.Fatalf("parallel observation reached the catalog: %d %d", response.Code, queries)
	}
	<-handler.busy

	response := call("local-token")
	if response.Code != http.StatusOK || queries != len(probes) || response.Header().Get("Cache-Control") != "no-store" ||
		strings.Contains(response.Body.String(), "private driver message") {
		t.Fatalf("worker observation status=%d queries=%d", response.Code, queries)
	}
	var body struct {
		Status string                `json:"status"`
		Queues []queueHealthSnapshot `json:"queues"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &body); err != nil || body.Status != "partial" || len(body.Queues) != len(probes) {
		t.Fatalf("decode partial observation: %v", err)
	}
	meta := body.Queues[0]
	if !meta.Observed || !meta.SampleCapped || meta.SampledRetries != 3 || meta.SampledProcessing != 4 ||
		meta.OldestReadySeconds == nil || *meta.OldestReadySeconds != 130 {
		t.Fatalf("worker progress was not reported: %#v", meta)
	}
	if body.Queues[3].Observed || body.Queues[4].EnabledHere {
		t.Fatal("unobserved queue or disabled executor was reported as healthy")
	}
}
