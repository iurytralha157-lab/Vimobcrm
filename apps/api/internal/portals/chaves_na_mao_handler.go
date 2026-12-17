package portals

import (
	"crypto/sha256"
	"errors"
	"fmt"
	"net/http"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func (handler Handler) GetChavesNaMao(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	item, err := handler.repo.GetChavesNaMao(r.Context(), tenantContext)
	if errors.Is(err, ErrNotFound) {
		httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: nil})
		return
	}
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: item})
}

func (handler Handler) SaveChavesNaMao(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	defer r.Body.Close()
	var request ChavesNaMaoSettingsRequest
	if err := httpserver.DecodeJSON(w, r, &request, maxPortalWebhookBody); err != nil {
		return
	}
	item, err := handler.repo.SaveChavesNaMao(r.Context(), tenantContext, request)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: item})
}

func (handler Handler) ActivateChavesNaMao(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	item, err := handler.repo.ActivateChavesNaMao(r.Context(), tenantContext)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: item})
}

func (handler Handler) PauseChavesNaMao(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	item, err := handler.repo.PauseChavesNaMao(r.Context(), tenantContext)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: item})
}

func (handler Handler) RegenerateChavesNaMaoFeedToken(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	item, err := handler.repo.RegenerateChavesNaMaoFeedToken(r.Context(), tenantContext)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: item})
}

func (handler Handler) ListChavesNaMaoPublications(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	items, err := handler.repo.ListChavesNaMaoPublications(r.Context(), tenantContext)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]map[string]any]{Data: items})
}

func (handler Handler) UpsertChavesNaMaoPublications(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	defer r.Body.Close()
	var request UpsertPublicationsRequest
	if err := httpserver.DecodeJSON(w, r, &request, maxPortalWebhookBody); err != nil {
		return
	}
	items, err := handler.repo.UpsertChavesNaMaoPublications(r.Context(), tenantContext, request)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]map[string]any]{Data: items})
}

func (handler Handler) ChavesNaMaoFeed(w http.ResponseWriter, r *http.Request) {
	token := cleanPathToken(r.PathValue("token"))
	body, err := handler.repo.BuildChavesNaMaoFeed(r.Context(), token)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	sum := sha256.Sum256(body)
	etag := fmt.Sprintf("\"%x\"", sum[:])
	w.Header().Set("ETag", etag)
	w.Header().Set("Cache-Control", "private, no-cache")
	if etagMatches(r.Header.Get("If-None-Match"), etag) {
		w.WriteHeader(http.StatusNotModified)
		return
	}
	w.Header().Set("Content-Type", "application/xml; charset=utf-8")
	w.WriteHeader(http.StatusOK)
	_, _ = w.Write(body)
}

// ChavesNaMaoLeadWebhook receives a lead pushed by Chaves na Mao. The path
// token selects the account; Basic email:token authenticates the provider.
func (handler Handler) ChavesNaMaoLeadWebhook(w http.ResponseWriter, r *http.Request) {
	token := cleanPathToken(r.PathValue("token"))
	if err := handler.repo.allowGrupoOLXPublicIngress(
		r.Context(), "chaves_na_mao_lead_webhook_ip_token", handler.publicClientIPResolver.Resolve(r), token, 120,
	); err != nil {
		_ = r.Body.Close()
		writePortalError(w, r, err)
		return
	}
	body, ok := readLimitedBody(w, r, maxGrupoOLXLeadWebhookBody)
	if !ok {
		return
	}
	result, err := handler.repo.ProcessChavesNaMaoLead(r.Context(), token, r.Header.Get("Authorization"), body)
	if err != nil {
		writePortalError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]any{"ok": true, "data": result})
}
