package realtime

import (
	"context"
	"encoding/json"
	"fmt"
	"math/rand/v2"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

const (
	heartbeatInterval       = 25 * time.Second
	sessionRecheckInterval  = time.Minute
	minimumStreamDuration   = 4 * time.Minute
	streamDurationJitterSec = 120
)

type Handler struct {
	hub                    *Hub
	activeSessionChecker   httpserver.ActiveSessionChecker
	streamSessionChecker   httpserver.ActiveSessionChecker
	sessionRecheckInterval time.Duration
}

func NewHandler(hub *Hub) Handler {
	return Handler{hub: hub, sessionRecheckInterval: sessionRecheckInterval}
}

func (handler Handler) WithActiveSessionChecker(checker httpserver.ActiveSessionChecker) Handler {
	handler.activeSessionChecker = checker
	return handler
}

// WithStreamSessionChecker uses a separate checker for replay, fanout, and idle
// probes. Admission always uses the individual active session checker.
func (handler Handler) WithStreamSessionChecker(checker httpserver.ActiveSessionChecker) Handler {
	handler.streamSessionChecker = checker
	return handler
}

func (handler Handler) Events(w http.ResponseWriter, r *http.Request) {
	user, hasUser := httpserver.UserFromContext(r.Context())
	if !hasUser || strings.TrimSpace(user.ID) == "" || strings.TrimSpace(user.SessionID) == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "session_missing", "An active session is required.")
		return
	}
	if user.JWTExpired(time.Now()) {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "session_expired", "The session has expired.")
		return
	}
	if !user.ExpiresAt.IsZero() {
		deadlineCtx, cancel := context.WithDeadline(r.Context(), user.ExpiresAt)
		defer cancel()
		r = r.WithContext(deadlineCtx)
	}
	if handler.activeSessionChecker == nil {
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "session_check_unavailable", "Session validation is unavailable.")
		return
	}
	active, err := handler.sessionActive(r.Context(), user.ID, user.SessionID, &handler.hub.sessionEntry)
	if user.JWTExpired(time.Now()) {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "session_expired", "The session has expired.")
		return
	}
	if err != nil {
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "session_check_unavailable", "Session validation is unavailable.")
		return
	}
	if !active {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "session_revoked", "The session is no longer active.")
		return
	}

	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	flusher, ok := w.(http.Flusher)
	if !ok {
		httpserver.WriteError(w, r, http.StatusInternalServerError, "streaming_not_supported", "Realtime streaming is not supported.")
		return
	}

	if controller := http.NewResponseController(w); controller != nil {
		_ = controller.SetWriteDeadline(user.ExpiresAt)
	}

	w.Header().Set("Content-Type", "text/event-stream")
	w.Header().Set("Cache-Control", "no-cache, no-transform")
	w.Header().Set("Connection", "keep-alive")
	w.Header().Set("X-Accel-Buffering", "no")

	events, unsubscribe, checkpoint := handler.hub.subscribe(r.Context(), tenantContext.OrganizationID, tenantContext.UserID)
	defer unsubscribe()

	lastSentID := checkpoint
	replayedEvents := 0
	resyncRequired := false
	durable := handler.hub.store != nil
	if replayCursor, ok := lastEventCursor(r.Header.Get("Last-Event-ID")); durable && ok && replayCursor != checkpoint {
		var replay Replay
		var err error
		if replayCursor > checkpoint {
			// A reconnect can reach a replica whose tail is behind the previous one.
			replay, err = handler.hub.Replay(r.Context(), tenantContext.OrganizationID, tenantContext.UserID, replayCursor, defaultReplayLimit)
		} else {
			replay, err = handler.hub.replayThrough(r.Context(), tenantContext.OrganizationID, tenantContext.UserID, replayCursor, checkpoint, defaultReplayLimit)
		}
		if err != nil {
			replay = Replay{Cursor: checkpoint, Reset: newResetEvent(tenantContext.OrganizationID, checkpoint, "replay_unavailable", 0)}
		}
		if active, err := handler.sessionActive(r.Context(), user.ID, user.SessionID, &handler.hub.sessionReplay); err != nil || !active {
			return
		}
		lastSentID = replay.Cursor
		if replay.Reset != nil {
			if err := writeSSE(w, flusher, *replay.Reset); err != nil {
				return
			}
			resyncRequired = true
		} else {
			latestMembershipEventIndex := latestTargetedMembershipEventIndex(
				replay.Events,
				tenantContext.UserID,
			)
			for index, event := range replay.Events {
				// A durable replay can contain a revoke followed by a later
				// reactivation. Only expose the latest membership state so an old
				// revoke cannot redirect an already-reactivated user.
				if isTargetedMembershipEvent(event, tenantContext.UserID) && index != latestMembershipEventIndex {
					continue
				}
				if err := writeSSE(w, flusher, event); err != nil {
					return
				}
				replayedEvents++
				if membershipEventRevokesAccess(event, tenantContext.UserID) {
					return
				}
				if active, err := handler.sessionActive(r.Context(), user.ID, user.SessionID, &handler.hub.sessionReplay); err != nil || !active {
					return
				}
			}
		}
	}

	connectedID := "connected"
	if durable {
		connectedID = strconv.FormatUint(lastSentID, 10)
	}
	if err := writeSSE(w, flusher, Event{
		ID:             connectedID,
		Type:           EventConnected,
		OrganizationID: tenantContext.OrganizationID,
		UserID:         tenantContext.UserID,
		CreatedAt:      time.Now().UTC(),
		Data: map[string]any{
			"memberRole":     tenantContext.MemberRole,
			"replayedEvents": replayedEvents,
			"resyncRequired": resyncRequired,
		},
	}); err != nil {
		return
	}

	ticker := time.NewTicker(heartbeatInterval)
	defer ticker.Stop()
	sessionTicker := time.NewTicker(handler.sessionRecheckInterval)
	defer sessionTicker.Stop()
	streamTimer := time.NewTimer(
		minimumStreamDuration +
			time.Duration(rand.IntN(streamDurationJitterSec))*time.Second,
	)
	defer streamTimer.Stop()

	for {
		select {
		case event, ok := <-events:
			if !ok {
				return
			}
			if eventID := parseCursor(event.ID); eventID > 0 {
				if eventID <= lastSentID {
					continue
				}
				lastSentID = eventID
			}
			if active, err := handler.sessionActive(r.Context(), user.ID, user.SessionID, &handler.hub.sessionFanout); err != nil || !active {
				return
			}
			if err := writeSSE(w, flusher, event); err != nil {
				return
			}
			if membershipEventRevokesAccess(event, tenantContext.UserID) {
				return
			}
			if event.Type == EventReset && event.Data["reason"] == "subscriber_backpressure" {
				// A collapsed queue may include an access change. Reauthorize on reconnect.
				return
			}
		case <-ticker.C:
			if err := writeSSEComment(w, flusher, "ping"); err != nil {
				return
			}
		case <-sessionTicker.C:
			if active, err := handler.sessionActive(r.Context(), user.ID, user.SessionID, &handler.hub.sessionIdle); err != nil || !active {
				return
			}
		case <-streamTimer.C:
			// Force a fresh JWT/tenant resolution periodically. The jitter avoids
			// reconnecting every browser at once after a deploy.
			return
		case <-r.Context().Done():
			return
		}
	}
}

func (handler Handler) sessionActive(ctx context.Context, userID, sessionID string, metrics *sessionCheckMetrics) (bool, error) {
	started := time.Now()
	checkCtx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	checker := handler.activeSessionChecker
	if handler.streamSessionChecker != nil && metrics != &handler.hub.sessionEntry {
		checker = handler.streamSessionChecker
	}
	active, err := checker.IsActive(checkCtx, userID, sessionID)
	metrics.elapsedMicroseconds.Add(uint64(time.Since(started).Microseconds()))
	metrics.checks.Add(1)
	if ctx.Err() != nil {
		return false, ctx.Err()
	}
	if handler.hub != nil {
		if err != nil {
			handler.hub.sessionCheckErrors.Add(1)
		} else if !active {
			handler.hub.inactiveSessionChecks.Add(1)
		}
	}
	return active, err
}

func latestTargetedMembershipEventIndex(events []Event, userID string) int {
	latest := -1
	for index, event := range events {
		if isTargetedMembershipEvent(event, userID) {
			latest = index
		}
	}
	return latest
}

func isTargetedMembershipEvent(event Event, userID string) bool {
	return event.Type == EventAccessMembershipChanged &&
		strings.EqualFold(strings.TrimSpace(event.AudienceUserID), strings.TrimSpace(userID))
}

func membershipEventRevokesAccess(event Event, userID string) bool {
	if !isTargetedMembershipEvent(event, userID) {
		return false
	}
	revoked, ok := event.Data["revoked"].(bool)
	return ok && revoked
}

func writeSSEComment(w http.ResponseWriter, flusher http.Flusher, value string) error {
	if _, err := fmt.Fprintf(w, ": %s\n\n", sanitizeSSELine(value)); err != nil {
		return err
	}
	flusher.Flush()
	return nil
}

func lastEventCursor(value string) (uint64, bool) {
	value = strings.TrimSpace(value)
	if value == "" {
		return 0, false
	}
	cursor, err := strconv.ParseUint(value, 10, 64)
	return cursor, err == nil
}

func writeSSE(w http.ResponseWriter, flusher http.Flusher, event Event) error {
	event = scheduleSafeSSEEvent(event)
	event = leadSafeSSEEvent(event)
	payload, err := json.Marshal(event)
	if err != nil {
		return err
	}

	if event.ID != "" {
		if _, err := fmt.Fprintf(w, "id: %s\n", sanitizeSSELine(event.ID)); err != nil {
			return err
		}
	}
	if event.Type != "" {
		if _, err := fmt.Fprintf(w, "event: %s\n", sanitizeSSELine(event.Type)); err != nil {
			return err
		}
	}
	for _, line := range strings.Split(string(payload), "\n") {
		if _, err := fmt.Fprintf(w, "data: %s\n", line); err != nil {
			return err
		}
	}
	if _, err := fmt.Fprint(w, "\n"); err != nil {
		return err
	}

	flusher.Flush()
	return nil
}

func sanitizeSSELine(value string) string {
	value = strings.ReplaceAll(value, "\r", "")
	value = strings.ReplaceAll(value, "\n", "")
	return value
}
