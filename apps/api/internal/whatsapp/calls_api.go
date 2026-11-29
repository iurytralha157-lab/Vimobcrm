package whatsapp

import (
	"net/http"
	"strconv"
	"strings"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
)

func (handler Handler) ListCalls(w http.ResponseWriter, r *http.Request) {
	if handler.repo.functions.callPilotSessionID == "" {
		writeWhatsAppError(w, r, ErrFeatureUnavailable)
		return
	}
	tenantContext, ok := requireTenant(w, r)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	calls, err := handler.repo.listOwnedCalls(r.Context(), tenantContext, r.PathValue("id"), limit)
	if err != nil {
		writeWhatsAppError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]WhatsAppCall]{Data: calls})
}

func (handler Handler) ListCallHistory(w http.ResponseWriter, r *http.Request) {
	if handler.repo.functions.callPilotSessionID == "" {
		writeWhatsAppError(w, r, ErrFeatureUnavailable)
		return
	}
	tenantContext, ok := requireTenant(w, r)
	if !ok {
		return
	}
	query := r.URL.Query()
	limit, beforeAt, beforeID, err := parseCallHistoryQuery(
		query.Get("limit"), query.Get("before_at"), query.Get("before_id"),
	)
	if err != nil {
		writeWhatsAppError(w, r, err)
		return
	}
	calls, err := handler.repo.listOwnedCallHistory(r.Context(), tenantContext, limit, beforeAt, beforeID)
	if err != nil {
		writeWhatsAppError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]WhatsAppCall]{Data: calls})
}

func (handler Handler) ListActiveCalls(w http.ResponseWriter, r *http.Request) {
	if handler.repo.functions.callPilotSessionID == "" {
		writeWhatsAppError(w, r, ErrFeatureUnavailable)
		return
	}
	tenantContext, ok := requireTenant(w, r)
	if !ok {
		return
	}
	calls, err := handler.repo.listActiveOwnedCalls(r.Context(), tenantContext)
	if err != nil {
		writeWhatsAppError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]WhatsAppCall]{Data: calls})
}

func (handler Handler) ListLeadCalls(w http.ResponseWriter, r *http.Request) {
	if handler.repo.functions.callPilotSessionID == "" {
		writeWhatsAppError(w, r, ErrFeatureUnavailable)
		return
	}
	tenantContext, ok := requireTenant(w, r)
	if !ok {
		return
	}
	calls, err := handler.repo.listLeadCalls(r.Context(), tenantContext, r.PathValue("id"))
	if err != nil {
		writeWhatsAppError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]WhatsAppCall]{Data: calls})
}

type startCallRequest struct {
	ExpectedSessionID string  `json:"expectedSessionId"`
	ExpectedLeadID    *string `json:"expectedLeadId"`
	ExpectedRemoteJID string  `json:"expectedRemoteJid"`
}

func (handler Handler) StartCall(w http.ResponseWriter, r *http.Request) {
	if handler.repo.functions.callPilotSessionID == "" {
		writeWhatsAppError(w, r, ErrFeatureUnavailable)
		return
	}
	tenantContext, ok := requireTenant(w, r)
	if !ok {
		return
	}
	var input startCallRequest
	if !decodeWhatsAppJSON(w, r, &input, 1<<12) {
		return
	}
	call, err := handler.repo.startCall(r.Context(), tenantContext, r.PathValue("id"), input)
	if err != nil {
		writeWhatsAppError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[WhatsAppCall]{Data: call})
}

func (handler Handler) CallAction(w http.ResponseWriter, r *http.Request) {
	if handler.repo.functions.callPilotSessionID == "" {
		writeWhatsAppError(w, r, ErrFeatureUnavailable)
		return
	}
	tenantContext, ok := requireTenant(w, r)
	if !ok {
		return
	}
	action := strings.TrimPrefix(r.URL.Path, "/")
	if at := strings.LastIndex(action, "/"); at >= 0 {
		action = action[at+1:]
	}
	call, err := handler.repo.callAction(r.Context(), tenantContext, r.PathValue("id"), action)
	if err != nil {
		writeWhatsAppError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[WhatsAppCall]{Data: call})
}
