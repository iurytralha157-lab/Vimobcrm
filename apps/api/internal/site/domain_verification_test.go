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

func TestVerifyDomainRequiresSitePermission(t *testing.T) {
	request := httptest.NewRequest(http.MethodPost, "/v1/site/domain/verify", nil)
	request = request.WithContext(tenant.ContextWithTenant(request.Context(), tenant.Context{
		UserRole: "admin", MemberRole: "user", OrganizationID: "e7061000-0000-4000-8000-000000000001",
	}))
	response := httptest.NewRecorder()

	Handler{}.VerifyDomain(response, request)

	if response.Code != http.StatusForbidden || !strings.Contains(response.Body.String(), "permission_denied") {
		t.Fatalf("domain verification without SettingsSite returned %d: %s", response.Code, response.Body)
	}
}

func TestSiteDomainContractPostgres(t *testing.T) {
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
		t.Fatal("Site domain test requires its isolated PostgreSQL fixture")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 25*time.Second)
	defer cancel()
	db, err := dbpkg.NewPostgres(ctx, dbpkg.Config{URL: dsn, MaxConns: 1})
	if err != nil {
		t.Fatal("connect to Site fixture")
	}
	t.Cleanup(db.Close)
	var fixture bool
	if err := db.Pool().QueryRow(ctx, "select to_regnamespace('vimob_site_domain_test_fixture') is not null").Scan(&fixture); err != nil || !fixture {
		t.Fatal("missing disposable Site fixture marker")
	}
	repo := NewRepository(db, StorageConfig{})
	handler := NewHandler(repo)
	const (
		a       = "e7061000-0000-4000-8000-000000000001"
		b       = "e7061000-0000-4000-8000-000000000002"
		domainA = "shared.verification.test"
		domainB = "published.verification.test"
	)
	scope := tenant.Context{OrganizationID: a, Permissions: []string{permissions.SettingsSite}}
	siteForA := func() *OrganizationSite {
		t.Helper()
		config, err := repo.GetSite(ctx, scope)
		if err != nil || config == nil {
			t.Fatalf("read fixture site: %v", err)
		}
		return config
	}
	sql := func(query string, args ...any) {
		t.Helper()
		if _, err := db.Pool().Exec(ctx, query, args...); err != nil {
			t.Fatalf("write Site fixture: %v", err)
		}
	}
	sql("insert into public.organizations (id, name, is_active) values ($1, 'Site A', true), ($2, 'Site B', true)", a, b)
	t.Cleanup(func() {
		cleanupCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		if _, err := db.Pool().Exec(cleanupCtx, "delete from public.organization_sites where organization_id in ($1, $2)", a, b); err != nil {
			t.Errorf("clean Site fixture: %v", err)
		}
		if _, err := db.Pool().Exec(cleanupCtx, "delete from public.organizations where id in ($1, $2)", a, b); err != nil {
			t.Errorf("clean fixture organizations: %v", err)
		}
	})
	sql(`insert into public.organization_sites
		(organization_id, is_active, subdomain, custom_domain, domain_verified, site_title, google_analytics_id)
		values ($1, true, 'site-a', $3, false, 'Site A', null),
		       ($2, true, 'shared', $4, true, 'Site B', 'G-ABC12345')`, a, b, domainA, domainB)

	resolve := func(domain string) map[string]any {
		t.Helper()
		request := httptest.NewRequest(http.MethodGet, "/v1/public/site/resolve?domain="+domain, nil).WithContext(ctx)
		response := httptest.NewRecorder()
		handler.ResolvePublicSite(response, request)
		if response.Code != http.StatusOK {
			t.Fatalf("resolve %s returned %d: %s", domain, response.Code, response.Body)
		}
		var result struct {
			Found  bool           `json:"found"`
			Config map[string]any `json:"site_config"`
		}
		if err := json.Unmarshal(response.Body.Bytes(), &result); err != nil || result.Found != (result.Config != nil) {
			t.Fatalf("invalid public site response for %s: %s", domain, response.Body)
		}
		return result.Config
	}
	if config := resolve(domainA); config != nil {
		t.Fatal("pending host must not resolve to itself or the other site's shared slug")
	}
	if config := resolve("shared"); config["organization_id"] != b {
		t.Fatal("exact bare slug must still resolve the intended site")
	}
	if config := resolve("site-a"); config["organization_id"] != a || config["custom_domain"] != nil || config["domain_verified"] != false {
		t.Fatal("slug lookup included a pending domain or resolved the wrong site")
	}
	if config := resolve(domainB); config["organization_id"] != b || config["custom_domain"] != domainB ||
		config["domain_verified"] != true || config["google_analytics_id"] != "G-ABC12345" || config["updated_at"] == nil {
		t.Fatal("published host did not return the public configuration used by Web and Workers")
	} else {
		for _, key := range []string{"domain_verification_token", "domain_verified_at", "created_at"} {
			if _, exists := config[key]; exists {
				t.Errorf("public response included %s", key)
			}
		}
	}
	sql("update public.organizations set is_active = false where id = $1", b)
	if resolve(domainB) != nil {
		t.Fatal("an inactive organization must not resolve via its verified host")
	}
	sql("update public.organizations set is_active = true where id = $1", b)

	verify := func(check func(context.Context, string, string) (bool, error)) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodPost, "/v1/site/domain/verify", nil)
		req = req.WithContext(tenant.ContextWithTenant(ctx, scope))
		response := httptest.NewRecorder()
		handler.verifyDomain(response, req, check)
		return response
	}
	oldToken := siteForA().DomainVerificationToken
	stale := verify(func(_ context.Context, domain, token string) (bool, error) {
		if domain != domainA || token != oldToken {
			t.Fatal("verification read the wrong domain challenge")
		}
		for _, next := range []string{"beta.verification.test", domainA} {
			if _, err := repo.UpdateSite(ctx, scope, map[string]any{"custom_domain": next}); err != nil {
				t.Fatalf("change the fixture domain: %v", err)
			}
		}
		return true, nil
	})
	if stale.Code != http.StatusConflict || !strings.Contains(stale.Body.String(), "site_domain_challenge_changed") {
		t.Fatalf("obsolete verification returned %d: %s", stale.Code, stale.Body)
	}
	current := siteForA()
	if current.DomainVerified || current.DomainVerificationToken == oldToken || resolve(domainA) != nil {
		t.Fatal("stale completion changed publication or the current challenge")
	}

	sql(`alter table public.organization_sites add constraint p02_fixture_verification_write_failure
		check (site_title <> 'Fixture write blocked' or not domain_verified)`)
	t.Cleanup(func() {
		cleanupCtx, stop := context.WithTimeout(context.Background(), 5*time.Second)
		defer stop()
		if _, err := db.Pool().Exec(cleanupCtx, "alter table public.organization_sites drop constraint p02_fixture_verification_write_failure"); err != nil {
			t.Errorf("clean fixture constraint: %v", err)
		}
	})
	sql("update public.organization_sites set site_title = 'Fixture write blocked' where organization_id = $1", a)
	matchesCurrent := func(_ context.Context, domain, token string) (bool, error) {
		return domain == domainA && token == current.DomainVerificationToken, nil
	}
	writeFailure := verify(matchesCurrent)
	if writeFailure.Code != http.StatusInternalServerError || siteForA().DomainVerified {
		t.Fatalf("failed database write returned %d or changed verification", writeFailure.Code)
	}
	sql("update public.organization_sites set site_title = 'Site A' where organization_id = $1", a)

	fresh := verify(matchesCurrent)
	if fresh.Code != http.StatusOK || !strings.Contains(fresh.Body.String(), `"verified":true`) {
		t.Fatalf("current challenge returned %d: %s", fresh.Code, fresh.Body)
	}
	if !siteForA().DomainVerified || resolve(domainA)["organization_id"] != a {
		t.Fatal("current challenge did not verify and publish the expected site's domain")
	}
}
