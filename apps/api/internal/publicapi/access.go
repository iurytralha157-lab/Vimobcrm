package publicapi

import (
	"context"
	"encoding/json"
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type tenantResolver interface {
	Resolve(ctx context.Context, userID string, organizationID string) (tenant.Context, error)
}

type leadReader interface {
	ListPipelines(ctx context.Context, organizationID string) ([]json.RawMessage, error)
	ListLeads(ctx context.Context, organizationID string, filter LeadListFilter) (LeadPage, error)
	GetLead(ctx context.Context, organizationID string, leadID string) (json.RawMessage, error)
}

type principalContextKey struct{}

// WithReadAccess wires the repository used by the read routes and the tenant
// resolver used by the routes that act as the key's creator (properties).
func (handler Handler) WithReadAccess(reader leadReader, resolver tenantResolver) Handler {
	handler.reader = reader
	handler.resolver = resolver
	return handler
}

func principalFromContext(ctx context.Context) (Principal, bool) {
	principal, ok := ctx.Value(principalContextKey{}).(Principal)
	return principal, ok
}

// authenticate runs the checks shared by every public API route: IP limit,
// key, billing/module, per-key limit and the scope the route needs.
func (handler Handler) authenticate(r *http.Request, scope ScopeSet) (Principal, error) {
	if err := handler.authorizer.AllowIP(r.Context(), handler.publicClientIPResolver.Resolve(r)); err != nil {
		return Principal{}, err
	}
	rawKey, ok := apiCredential(r)
	if !ok {
		return Principal{}, ErrInvalidCredentials
	}
	principal, err := handler.authorizer.Authenticate(r.Context(), rawKey)
	if err != nil {
		return Principal{}, err
	}
	if err := handler.authorizer.AllowPrincipal(r.Context(), principal); err != nil {
		return Principal{}, err
	}
	if !principal.Scopes.Has(scope) {
		return Principal{}, ErrScopeDenied
	}
	return principal, nil
}

// Scoped protects a public route with an API key that has the scope. The key's
// organization goes into the request context.
func (handler Handler) Scoped(scope ScopeSet, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		principal, err := handler.authenticate(r, scope)
		if err != nil {
			writePublicAPIError(w, r, err)
			return
		}
		_ = handler.authorizer.MarkUsed(r.Context(), principal)
		next.ServeHTTP(w, r.WithContext(context.WithValue(r.Context(), principalContextKey{}, principal)))
	})
}

// ActingAsKeyOwner protects a route that reuses an internal CRM handler. The
// request runs with the tenant context of the user who generated the key, so
// every permission and business rule of the CRM still applies. Super admin
// powers are never carried into the public API.
func (handler Handler) ActingAsKeyOwner(scope ScopeSet, next http.Handler) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		principal, err := handler.authenticate(r, scope)
		if err != nil {
			writePublicAPIError(w, r, err)
			return
		}
		if handler.resolver == nil || strings.TrimSpace(principal.CreatedBy) == "" {
			writePublicAPIError(w, r, ErrKeyOwnerUnavailable)
			return
		}
		tenantContext, err := handler.resolver.Resolve(r.Context(), principal.CreatedBy, principal.OrganizationID)
		if err != nil || tenantContext.OrganizationID != principal.OrganizationID {
			writePublicAPIError(w, r, ErrKeyOwnerUnavailable)
			return
		}
		tenantContext.IsSuperAdmin = false
		_ = handler.authorizer.MarkUsed(r.Context(), principal)
		ctx := context.WithValue(r.Context(), principalContextKey{}, principal)
		next.ServeHTTP(w, r.WithContext(tenant.ContextWithTenant(ctx, tenantContext)))
	})
}

func (handler Handler) ListPipelines(w http.ResponseWriter, r *http.Request) {
	principal, ok := principalFromContext(r.Context())
	if !ok || handler.reader == nil {
		writePublicAPIError(w, r, ErrInvalidCredentials)
		return
	}
	items, err := handler.reader.ListPipelines(r.Context(), principal.OrganizationID)
	if err != nil {
		writePublicAPIError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]json.RawMessage]{Data: items})
}

func (handler Handler) ListLeads(w http.ResponseWriter, r *http.Request) {
	principal, ok := principalFromContext(r.Context())
	if !ok || handler.reader == nil {
		writePublicAPIError(w, r, ErrInvalidCredentials)
		return
	}
	filter, err := parseLeadListFilter(r)
	if err != nil {
		writePublicAPIError(w, r, err)
		return
	}
	page, err := handler.reader.ListLeads(r.Context(), principal.OrganizationID, filter)
	if err != nil {
		writePublicAPIError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, page)
}

func (handler Handler) GetLead(w http.ResponseWriter, r *http.Request) {
	principal, ok := principalFromContext(r.Context())
	if !ok || handler.reader == nil {
		writePublicAPIError(w, r, ErrInvalidCredentials)
		return
	}
	lead, err := handler.reader.GetLead(r.Context(), principal.OrganizationID, strings.TrimSpace(r.PathValue("id")))
	if err != nil {
		writePublicAPIError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[json.RawMessage]{Data: lead})
}

func parseLeadListFilter(r *http.Request) (LeadListFilter, error) {
	query := r.URL.Query()
	filter := LeadListFilter{Limit: defaultLeadPageSize}
	if raw := strings.TrimSpace(query.Get("limit")); raw != "" {
		limit, err := strconv.Atoi(raw)
		if err != nil || limit < 1 || limit > maxLeadPageSize {
			return LeadListFilter{}, ErrInvalidInput
		}
		filter.Limit = limit
	}
	if raw := strings.TrimSpace(query.Get("updated_since")); raw != "" {
		since, err := time.Parse(time.RFC3339, raw)
		if err != nil {
			return LeadListFilter{}, ErrInvalidInput
		}
		filter.UpdatedSince = &since
	}
	for _, item := range []struct {
		key    string
		target *string
	}{
		{"pipeline_id", &filter.PipelineID},
		{"stage_id", &filter.StageID},
	} {
		if raw := strings.TrimSpace(query.Get(item.key)); raw != "" {
			if !isUUID(raw) {
				return LeadListFilter{}, ErrInvalidInput
			}
			*item.target = strings.ToLower(raw)
		}
	}
	if raw := strings.TrimSpace(query.Get("email")); raw != "" {
		if len(raw) > 320 {
			return LeadListFilter{}, ErrInvalidInput
		}
		filter.Email = raw
	}
	if raw := strings.TrimSpace(query.Get("phone")); raw != "" {
		digits := digitsOnly(raw)
		if len(digits) < 8 || len(digits) > 15 {
			return LeadListFilter{}, ErrInvalidInput
		}
		filter.Phone = digits
	}
	cursor, err := decodeLeadCursor(query.Get("cursor"))
	if err != nil {
		return LeadListFilter{}, err
	}
	filter.Cursor = cursor
	return filter, nil
}
