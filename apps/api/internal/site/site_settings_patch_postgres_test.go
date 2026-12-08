package site

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func openSiteSettingsTestFixture(t *testing.T) (*dbpkg.Postgres, context.Context) {
	t.Helper()
	dsn := os.Getenv("VIMOB_SITE_DOMAIN_TEST_DATABASE_URL")
	if dsn == "" {
		t.Skip("set VIMOB_SITE_DOMAIN_TEST_DATABASE_URL to the disposable Site fixture")
	}
	config, err := pgx.ParseConfig(dsn)
	if err != nil {
		t.Fatal("invalid Site fixture database configuration")
	}
	if len(config.Fallbacks) != 0 ||
		(config.Host != "127.0.0.1" && config.Host != "::1" && config.Host != "/pgscratch/socket") {
		t.Fatal("Site settings test requires its isolated PostgreSQL fixture")
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	t.Cleanup(cancel)
	db, err := dbpkg.NewPostgres(ctx, dbpkg.Config{URL: dsn, MaxConns: 1})
	if err != nil {
		t.Fatal("connect to Site fixture")
	}
	t.Cleanup(db.Close)
	var fixture bool
	if err := db.Pool().QueryRow(ctx, "select to_regnamespace('vimob_site_domain_test_fixture') is not null").Scan(&fixture); err != nil || !fixture {
		t.Fatal("missing disposable Site fixture marker")
	}
	return db, ctx
}

func TestSiteSettingsPatchPreservesLegacyDataPostgres(t *testing.T) {
	db, ctx := openSiteSettingsTestFixture(t)
	const (
		orgA   = "e7062000-0000-4000-8000-000000000001"
		orgB   = "e7062000-0000-4000-8000-000000000002"
		script = "<!-- configuração antiga -->"
	)
	type stat struct {
		Value string `json:"value"`
		Label string `json:"label"`
	}
	wantStats := [6]stat{{"1", "Um"}, {"2", "Dois"}, {"3", "Três"}, {"4", "Quatro"}, {"5", "Cinco"}, {"6", "Seis"}}
	statsJSON, err := json.Marshal(wantStats)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool().Exec(ctx, `insert into public.organizations (id, name, is_active)
		values ($1, 'Site de teste A', true), ($2, 'Site de teste B', true)`, orgA, orgB); err != nil {
		t.Fatalf("seed fixture organizations: %v", err)
	}
	t.Cleanup(func() {
		cleanupCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		if _, err := db.Pool().Exec(cleanupCtx, "delete from public.organization_sites where organization_id in ($1, $2)", orgA, orgB); err != nil {
			t.Errorf("clean fixture sites: %v", err)
		}
		if _, err := db.Pool().Exec(cleanupCtx, "delete from public.organizations where id in ($1, $2)", orgA, orgB); err != nil {
			t.Errorf("clean fixture organizations: %v", err)
		}
	})
	if _, err := db.Pool().Exec(ctx, `insert into public.organization_sites
		(organization_id, subdomain, site_title, primary_color, about_stats, head_scripts)
		values ($1, 'settings-test-a', 'Site A', '#112233', $3::jsonb, $4),
		       ($2, 'settings-test-b', 'Site B', '#223344', $3::jsonb, $4)`, orgA, orgB, string(statsJSON), script); err != nil {
		t.Fatalf("seed fixture sites: %v", err)
	}

	repo := NewRepository(db, StorageConfig{})
	handler := NewHandler(repo)
	scope := tenant.Context{OrganizationID: orgA, Permissions: []string{permissions.SettingsSite}}
	patch := func(payload string) OrganizationSite {
		t.Helper()
		request := httptest.NewRequest(http.MethodPatch, "/v1/site", strings.NewReader(payload))
		request = request.WithContext(tenant.ContextWithTenant(ctx, scope))
		response := httptest.NewRecorder()
		handler.UpdateSite(response, request)
		if response.Code != http.StatusOK {
			t.Fatalf("site PATCH returned %d: %s", response.Code, response.Body.String())
		}
		var result Envelope[OrganizationSite]
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil {
			t.Fatalf("decode saved site: %v", err)
		}
		return result.Data
	}
	assertSite := func(site OrganizationSite, organizationID, name, color string, headScripts *string) {
		t.Helper()
		if site.OrganizationID != organizationID || site.SiteTitle == nil || *site.SiteTitle != name || site.PrimaryColor == nil || *site.PrimaryColor != color {
			t.Fatal("site scope, title, or color differs after field-level PATCH")
		}
		if (headScripts == nil) != (site.HeadScripts == nil) || (headScripts != nil && *headScripts != *site.HeadScripts) {
			t.Fatal("site scripts differ after field-level PATCH")
		}
		var actual []stat
		if site.AboutStats == nil || json.Unmarshal(*site.AboutStats, &actual) != nil || len(actual) != len(wantStats) || [6]stat(actual) != wantStats {
			t.Fatal("the six original About statistics did not survive the PATCH")
		}
	}
	legacyScript := script
	assertSite(patch(`{"primary_color":"#FF5122"}`), orgA, "Site A", "#FF5122", &legacyScript)
	assertSite(patch(`{"site_title":"  Imobiliária A  "}`), orgA, "Imobiliária A", "#FF5122", &legacyScript)
	assertSite(patch(`{"head_scripts":null}`), orgA, "Imobiliária A", "#FF5122", nil)

	saved, err := repo.GetSite(ctx, scope)
	if err != nil || saved == nil {
		t.Fatalf("reload updated Site fixture: %v", err)
	}
	assertSite(*saved, orgA, "Imobiliária A", "#FF5122", nil)
	other, err := repo.GetSite(ctx, tenant.Context{OrganizationID: orgB, Permissions: []string{permissions.SettingsSite}})
	if err != nil || other == nil {
		t.Fatalf("reload other Site fixture: %v", err)
	}
	assertSite(*other, orgB, "Site B", "#223344", &legacyScript)
}
