package health

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type unavailableDatabase struct{}

func (unavailableDatabase) Ping(context.Context) error {
	return errors.New("private database details must not leak")
}

func TestDatabaseAndDrainAffectTrafficReadinessOnly(t *testing.T) {
	handler := Handler{db: unavailableDatabase{}, timeout: time.Second}
	response := httptest.NewRecorder()
	handler.Ready(response, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if response.Code != http.StatusServiceUnavailable ||
		!strings.Contains(response.Body.String(), "database_unavailable") ||
		strings.Contains(response.Body.String(), "private database") {
		t.Fatalf("database traffic readiness = %d %s", response.Code, response.Body.String())
	}
	response = httptest.NewRecorder()
	draining := make(chan struct{})
	close(draining)
	handler.WithDrainSignal(draining).Ready(response, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if response.Code != http.StatusServiceUnavailable || !strings.Contains(response.Body.String(), "server_draining") {
		t.Fatalf("draining traffic readiness = %d %s", response.Code, response.Body.String())
	}
	response = httptest.NewRecorder()
	handler.Health(response, httptest.NewRequest(http.MethodGet, "/healthz", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("process liveness status = %d", response.Code)
	}
}

func TestWorkerProgressDoesNotAffectTrafficReadiness(t *testing.T) {
	handler := Handler{db: successfulPinger{}, timeout: time.Second}.WithRuntimeStats(func() map[string]any {
		return map[string]any{"worker_stalled": true}
	})
	response := httptest.NewRecorder()
	handler.Ready(response, httptest.NewRequest(http.MethodGet, "/readyz", nil))
	if response.Code != http.StatusOK {
		t.Fatalf("traffic readiness with worker stalled = %d", response.Code)
	}
}
