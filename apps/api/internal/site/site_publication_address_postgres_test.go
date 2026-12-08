package site

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestSitePublicationAddressAndMaintenancePostgres(t *testing.T) {
	db, ctx := openSiteSettingsTestFixture(t)
	const (
		draft    = "e7063000-0000-4000-8000-000000000001"
		verified = "e7063000-0000-4000-8000-000000000002"
		legacy   = "e7063000-0000-4000-8000-000000000003"
	)
	seed := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Pool().Exec(ctx, query, args...); err != nil {
			t.Fatalf("seed publication fixture: %v", err)
		}
	}
	seed(`insert into public.organizations (id, name, is_active) values
		($1, 'Draft site', true), ($2, 'Verified site', true), ($3, 'Legacy site', true)`, draft, verified, legacy)
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		if _, err := db.Pool().Exec(cleanupCtx, "delete from public.organization_sites where organization_id in ($1, $2, $3)", draft, verified, legacy); err != nil {
			t.Errorf("clean fixture sites: %v", err)
		}
		if _, err := db.Pool().Exec(cleanupCtx, "delete from public.organizations where id in ($1, $2, $3)", draft, verified, legacy); err != nil {
			t.Errorf("clean fixture organizations: %v", err)
		}
	})
	seed(`insert into public.organization_sites (organization_id, is_active, subdomain, custom_domain, domain_verified, site_title) values
		($1, false, null, 'draft-site.test', false, 'Draft site'),
		($2, true, null, 'verified-site.test', true, 'Verified site'),
		($3, true, null, null, false, 'Legacy site')`, draft, verified, legacy)

	repo := NewRepository(db, StorageConfig{})
	handler := NewHandler(repo)
	write := func(method, organizationID, payload string, status int, code string) OrganizationSite {
		t.Helper()
		request := httptest.NewRequest(method, "/v1/site", strings.NewReader(payload))
		scope := tenant.Context{OrganizationID: organizationID, Permissions: []string{permissions.SettingsSite}}
		request = request.WithContext(tenant.ContextWithTenant(ctx, scope))
		response := httptest.NewRecorder()
		if method == http.MethodPatch {
			handler.UpdateSite(response, request)
		} else {
			handler.CreateSite(response, request)
		}
		if response.Code != status || (code != "" && !strings.Contains(response.Body.String(), `"code":"`+code+`"`)) {
			t.Fatalf("%s %s returned %d: %s", method, payload, response.Code, response.Body.String())
		}
		var result Envelope[OrganizationSite]
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatalf("decode site response: %v", err)
		}
		return result.Data
	}
	patch := func(organizationID, payload string, status int, code string) OrganizationSite {
		t.Helper()
		return write(http.MethodPatch, organizationID, payload, status, code)
	}
	resolve := func(address string, found bool) map[string]any {
		t.Helper()
		request := httptest.NewRequest(http.MethodGet, "/v1/public/site/resolve?domain="+address, nil).WithContext(ctx)
		response := httptest.NewRecorder()
		handler.ResolvePublicSite(response, request)
		if response.Code != http.StatusOK || response.Header().Get("Cache-Control") != "no-store" {
			t.Fatalf("resolve %s returned %d or cacheable response", address, response.Code)
		}
		var result struct {
			Found  bool           `json:"found"`
			Config map[string]any `json:"site_config"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil || result.Found != found {
			t.Fatalf("resolve %s = %s, expected found=%v", address, response.Body.String(), found)
		}
		return result.Config
	}

	write(http.MethodPost, draft, `{"is_active":true,"custom_domain":"draft-site.test"}`, http.StatusUnprocessableEntity, "site_publication_address_required")
	patch(draft, `{"is_active":true}`, http.StatusUnprocessableEntity, "site_publication_address_required")
	patch(draft, `{"site_title":"Saved offline"}`, http.StatusOK, "")
	patch(legacy, `{"site_title":"Existing legacy configuration"}`, http.StatusOK, "")
	patch(legacy, `{"is_active":true}`, http.StatusUnprocessableEntity, "site_publication_address_required")
	patch(legacy, `{"is_active":null}`, http.StatusBadRequest, "invalid_site_input")
	patch(legacy, `{"is_active":false}`, http.StatusOK, "")

	savedDraft := patch(draft, `{"is_active":true,"subdomain":"draft-site"}`, http.StatusOK, "")
	if config := resolve("draft-site", true); config["organization_id"] != draft {
		t.Fatal("published slug resolves another organization")
	}
	resolve("draft-site.test", false)
	patch(draft, `{"subdomain":null,"custom_domain":"new-draft-site.test","site_title":"Rejected change"}`, http.StatusUnprocessableEntity, "site_publication_address_required")
	if config := resolve("draft-site", true); config["site_title"] != "Saved offline" {
		t.Fatal("rejected address update modified other site settings")
	}
	changedDraft := patch(draft, `{"custom_domain":"new-draft-site.test"}`, http.StatusOK, "")
	if changedDraft.DomainVerified || changedDraft.DomainVerificationToken == savedDraft.DomainVerificationToken {
		t.Fatal("changed domain must have a new unverified challenge")
	}

	unchanged := patch(verified, `{"subdomain":null,"custom_domain":"VERIFIED-SITE.TEST"}`, http.StatusOK, "")
	if !unchanged.DomainVerified {
		t.Fatal("saving existing normalized domain must preserve verification")
	}
	patch(verified, `{"custom_domain":"different-site.test"}`, http.StatusUnprocessableEntity, "site_publication_address_required")
	resolve("verified-site.test", true)
	patch(verified, `{"subdomain":"draft-site"}`, http.StatusConflict, "site_slug_in_use")
	patch(verified, `{"subdomain":"verified-fallback","custom_domain":"new-draft-site.test"}`, http.StatusConflict, "site_domain_in_use")
	patch(verified, `{"subdomain":"verified-fallback","custom_domain":"different-site.test"}`, http.StatusOK, "")
	resolve("verified-site.test", false)
	resolve("different-site.test", false)
	resolve("verified-fallback", true)

	patch(draft, `{"maintenance_mode":true,"maintenance_message":"Temporary pause"}`, http.StatusOK, "")
	if config := resolve("draft-site", true); config["maintenance_mode"] != true || config["maintenance_message"] != "Temporary pause" {
		t.Fatal("maintenance must keep the public address with its maintenance message")
	}
	if _, err := repo.PublicSiteData(ctx, draft, "properties", nil); !errors.Is(err, ErrSiteNotFound) {
		t.Fatalf("public catalog should be unavailable during maintenance, got %v", err)
	}
	if _, err := repo.ListPublicMenuItems(ctx, draft); !errors.Is(err, ErrSiteNotFound) {
		t.Fatalf("public menu should be unavailable during maintenance, got %v", err)
	}
	if _, err := repo.ListPublicSearchFilters(ctx, draft); !errors.Is(err, ErrSiteNotFound) {
		t.Fatalf("public search filters should be unavailable during maintenance, got %v", err)
	}
	if err := repo.ensurePublicSiteActive(ctx, draft); err != nil {
		t.Fatalf("the active-site guard used by previously opened contact forms rejected maintenance: %v", err)
	}
	patch(draft, `{"maintenance_mode":false}`, http.StatusOK, "")
	if err := repo.ensurePublicSiteBrowsable(ctx, draft); err != nil {
		t.Fatalf("turning maintenance off should restore public browsing: %v", err)
	}
	patch(draft, `{"is_active":false,"subdomain":null,"custom_domain":null}`, http.StatusOK, "")
	resolve("draft-site", false)
	if err := repo.ensurePublicSiteActive(ctx, draft); !errors.Is(err, ErrSiteNotFound) {
		t.Fatalf("unpublication must close the public active-site guard, got %v", err)
	}
}
