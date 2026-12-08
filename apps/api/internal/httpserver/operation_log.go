package httpserver

import (
	"context"
	"errors"
	"log/slog"
	"net/http"
	"time"
)

type operationLoggerContextKey struct{}

// LogOperation records an application-defined phase without raw request values.
func LogOperation(r *http.Request, operation, phase string, startedAt time.Time, err error) {
	logger, ok := r.Context().Value(operationLoggerContextKey{}).(*slog.Logger)
	if !ok {
		return
	}
	logger.InfoContext(r.Context(), "http operation",
		"operation", operation,
		"phase", phase,
		"cause_class", operationCause(err),
		"route", RouteTemplate(r.Pattern),
		"request_id", SafeRequestID(RequestIDFromContext(r.Context())),
		"duration_ms", time.Since(startedAt).Milliseconds(),
	)
}

func operationCause(err error) string {
	switch {
	case err == nil:
		return ""
	case errors.Is(err, context.Canceled):
		return "cancelled"
	case errors.Is(err, context.DeadlineExceeded):
		return "deadline_exceeded"
	}
	var databaseError interface{ SQLState() string }
	if errors.As(err, &databaseError) {
		state := databaseError.SQLState()
		if len(state) >= 2 {
			switch state[:2] {
			case "08":
				return "database_connection"
			case "23":
				return "database_constraint"
			case "40":
				return "database_transaction"
			case "42":
				return "database_contract"
			}
		}
		return "database_error"
	}
	return "operation_error"
}
