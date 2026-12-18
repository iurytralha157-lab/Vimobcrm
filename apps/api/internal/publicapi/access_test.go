package publicapi

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strings"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestParseScopesFallsBackToLeadCreation(t *testing.T) {
	if got := ParseScopes(nil); got != LegacyScopes {
		t.Fatalf("empty scopes = %v, want legacy", got)
	}
	if got := parseScopesJSON([]byte(`not json`)); got != LegacyScopes {
		t.Fatalf("invalid json = %v, want legacy", got)
	}
	set := parseScopesJSON([]byte(`["leads:read","properties:write","unknown"]`))
	if !set.Has(ScopeLeadsRead) || !set.Has(ScopePropertiesWrite) || set.Has(ScopeLeadsWrite) || set.Has(ScopePropertiesRead) {
		t.Fatalf("parsed scopes = %v", set.Names())
	}
}

func TestCreateLeadRejectsKeyWithoutLeadWriteScope(t *testing.T) {
	authorizer := &fakeAuthorizer{principal: Principal{KeyID: testKeyID, OrganizationID: testOrgID, Scopes: ScopeLeadsRead}}
	intake := &fakeLeadIntake{}
	handler := newTestHandler(authorizer, intake)
	recorder := httptest.NewRecorder()
	handler.CreateLead(recorder, newLeadRequest(`{"name":"Lead","phone":"11999999999"}`))
	if recorder.Code != http.StatusForbidden || !strings.Contains(recorder.Body.String(), "api_scope_denied") {
		t.Fatalf("status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	if intake.organizationID != "" {
		t.Fatal("lead intake must not run without the leads:write scope")
	}
}

type fakeReader struct {
	filter LeadListFilter
	org    string
}

func (reader *fakeReader) ListPipelines(_ context.Context, organizationID string) ([]json.RawMessage, error) {
	reader.org = organizationID
	return []json.RawMessage{json.RawMessage(`{"id":"p"}`)}, nil
}

func (reader *fakeReader) ListLeads(_ context.Context, organizationID string, filter LeadListFilter) (LeadPage, error) {
	reader.org = organizationID
	reader.filter = filter
	return LeadPage{Data: []json.RawMessage{}}, nil
}

func (reader *fakeReader) GetLead(_ context.Context, organizationID string, leadID string) (json.RawMessage, error) {
	reader.org = organizationID
	if leadID != testLeadID {
		return nil, ErrNotFound
	}
	return json.RawMessage(`{"id":"` + testLeadID + `"}`), nil
}

func newReadRequest(method string, target string) *http.Request {
	request := httptest.NewRequest(method, target, nil)
	request.Header.Set("Authorization", "Bearer "+testAPIKey)
	return request
}

func TestScopedRoutesCheckScopeAndUseKeyOrganization(t *testing.T) {
	reader := &fakeReader{}
	denied := &fakeAuthorizer{principal: Principal{KeyID: testKeyID, OrganizationID: testOrgID, Scopes: LegacyScopes}}
	handler := newTestHandler(denied, &fakeLeadIntake{}).WithReadAccess(reader, nil)
	recorder := httptest.NewRecorder()
	handler.Scoped(ScopeLeadsRead, http.HandlerFunc(handler.ListPipelines)).ServeHTTP(recorder, newReadRequest(http.MethodGet, "/v1/public/api/pipelines"))
	if recorder.Code != http.StatusForbidden {
		t.Fatalf("legacy key status = %d", recorder.Code)
	}

	allowed := &fakeAuthorizer{principal: Principal{KeyID: testKeyID, OrganizationID: testOrgID, Scopes: ScopeLeadsRead}}
	handler = newTestHandler(allowed, &fakeLeadIntake{}).WithReadAccess(reader, nil)
	recorder = httptest.NewRecorder()
	query := url.Values{"limit": {"10"}, "stage_id": {"DDDDDDDD-DDDD-4DDD-8DDD-DDDDDDDDDDDD"}, "phone": {"(11) 99999-9999"}, "updated_since": {"2026-12-01T00:00:00Z"}}
	handler.Scoped(ScopeLeadsRead, http.HandlerFunc(handler.ListLeads)).ServeHTTP(recorder, newReadRequest(http.MethodGet, "/v1/public/api/leads?"+query.Encode()))
	if recorder.Code != http.StatusOK {
		t.Fatalf("list status = %d body = %s", recorder.Code, recorder.Body.String())
	}
	if reader.org != testOrgID || reader.filter.Limit != 10 || reader.filter.Phone != "11999999999" ||
		reader.filter.StageID != "dddddddd-dddd-4ddd-8ddd-dddddddddddd" || reader.filter.UpdatedSince == nil {
		t.Fatalf("filter = %+v org = %s", reader.filter, reader.org)
	}
	if allowed.markUsedCalls != 1 {
		t.Fatalf("mark used calls = %d", allowed.markUsedCalls)
	}
}

func TestListLeadsRejectsInvalidFilters(t *testing.T) {
	for _, target := range []string{
		"/v1/public/api/leads?limit=0",
		"/v1/public/api/leads?limit=101",
		"/v1/public/api/leads?pipeline_id=nope",
		"/v1/public/api/leads?updated_since=ontem",
		"/v1/public/api/leads?cursor=bm9wZQ",
		"/v1/public/api/leads?phone=12",
	} {
		_, err := parseLeadListFilter(httptest.NewRequest(http.MethodGet, target, nil))
		if !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("%s: err = %v", target, err)
		}
	}
}

func TestLeadCursorRoundTrip(t *testing.T) {
	cursor := leadCursor{ID: testLeadID}
	cursor.UpdatedAt = cursor.UpdatedAt.AddDate(2026, 11, 17)
	decoded, err := decodeLeadCursor(encodeLeadCursor(cursor))
	if err != nil || decoded.ID != testLeadID || !decoded.UpdatedAt.Equal(cursor.UpdatedAt) {
		t.Fatalf("decoded = %+v err = %v", decoded, err)
	}
}

type fakeResolver struct {
	context tenant.Context
	err     error
	userID  string
}

func (resolver *fakeResolver) Resolve(_ context.Context, userID string, organizationID string) (tenant.Context, error) {
	resolver.userID = userID
	if resolver.err != nil {
		return tenant.Context{}, resolver.err
	}
	resolver.context.OrganizationID = organizationID
	return resolver.context, nil
}

func TestActingAsKeyOwnerUsesCreatorWithoutSuperAdmin(t *testing.T) {
	const ownerID = "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee"
	authorizer := &fakeAuthorizer{principal: Principal{KeyID: testKeyID, OrganizationID: testOrgID, CreatedBy: ownerID, Scopes: ScopePropertiesWrite}}
	resolver := &fakeResolver{context: tenant.Context{UserID: ownerID, IsSuperAdmin: true, Permissions: []string{"property_manage"}}}
	handler := newTestHandler(authorizer, &fakeLeadIntake{}).WithReadAccess(&fakeReader{}, resolver)
	var seen tenant.Context
	next := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		seen, _ = tenant.FromContext(r.Context())
		w.WriteHeader(http.StatusNoContent)
	})
	recorder := httptest.NewRecorder()
	handler.ActingAsKeyOwner(ScopePropertiesWrite, next).ServeHTTP(recorder, newReadRequest(http.MethodPost, "/v1/public/api/properties"))
	if recorder.Code != http.StatusNoContent || resolver.userID != ownerID || seen.OrganizationID != testOrgID || seen.IsSuperAdmin {
		t.Fatalf("status = %d seen = %+v", recorder.Code, seen)
	}

	authorizer.principal.CreatedBy = ""
	recorder = httptest.NewRecorder()
	handler.ActingAsKeyOwner(ScopePropertiesWrite, next).ServeHTTP(recorder, newReadRequest(http.MethodPost, "/v1/public/api/properties"))
	if recorder.Code != http.StatusForbidden || !strings.Contains(recorder.Body.String(), "api_key_owner_unavailable") {
		t.Fatalf("missing owner status = %d body = %s", recorder.Code, recorder.Body.String())
	}

	authorizer.principal.CreatedBy = ownerID
	authorizer.principal.Scopes = ScopePropertiesRead
	recorder = httptest.NewRecorder()
	handler.ActingAsKeyOwner(ScopePropertiesWrite, next).ServeHTTP(recorder, newReadRequest(http.MethodPost, "/v1/public/api/properties"))
	if recorder.Code != http.StatusForbidden || !strings.Contains(recorder.Body.String(), "api_scope_denied") {
		t.Fatalf("read-only key status = %d body = %s", recorder.Code, recorder.Body.String())
	}
}
