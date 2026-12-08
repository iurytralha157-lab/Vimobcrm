package users

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"testing"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func TestOrganizationUserOptionsAndImportEmailReferences(t *testing.T) {
	dsn := os.Getenv("VIMOB_MEMBERSHIP_PATCH_TEST_URL")
	if dsn == "" {
		t.Skip("enable the isolated loopback membership fixture")
	}
	target, err := url.Parse(dsn)
	if err != nil || target.Host != "127.0.0.1:65442" || target.Path != "/postgres" ||
		target.RawQuery != "sslmode=disable" || target.User == nil || target.User.Username() != "postgres" {
		t.Fatal("user option test requires the expected loopback fixture")
	}
	ctx := t.Context()
	database, err := dbpkg.NewPostgres(ctx, dbpkg.Config{URL: dsn, MaxConns: 2, HealthTimeout: 5 * time.Second})
	if err != nil {
		t.Fatal("connect to membership fixture")
	}
	t.Cleanup(database.Close)
	var marker bool
	if err := database.Pool().QueryRow(ctx, "select to_regnamespace('vimob_membership_patch_test_fixture') is not null").Scan(&marker); err != nil || !marker {
		t.Fatal("missing disposable membership fixture marker")
	}
	const (
		a        = "45150000-0000-4000-8000-000000000001"
		b        = "45150000-0000-4000-8000-000000000002"
		active   = "45150000-0000-4000-8000-000000000011"
		inactive = "45150000-0000-4000-8000-000000000012"
		foreign  = "45150000-0000-4000-8000-000000000013"
	)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := database.Pool().Exec(ctx, query, args...); err != nil {
			t.Fatalf("write user options fixture: %v", err)
		}
	}
	exec("insert into public.organizations (id,is_active) values ($1,true),($2,true)", a, b)
	exec(`insert into public.users (id,organization_id,name,email,role,is_active,whatsapp)
		values ($1,$5,'Shared member','active@example.test','user',true,'555000'),
		       ($2,$4,'Inactive member','inactive@example.test','user',true,'555001'),
		       ($3,$5,'Foreign member','foreign@example.test','user',true,'555002')`, active, inactive, foreign, a, b)
	exec(`insert into public.organization_members (organization_id,user_id,role,is_active)
		values ($1,$3,'user',true),($1,$4,'user',false),($2,$5,'user',true)`, a, b, active, inactive, foreign)

	handler := NewHandler(NewRepository(database, AuthAdminConfig{}))
	operator := tenant.Context{OrganizationID: a, UserID: active, MemberRole: "user",
		Permissions: []string{permissions.LeadImport, permissions.LeadOperate, permissions.PropertyView}}
	management := operator
	management.MemberRole = "admin"
	list := func(path string, scope tenant.Context) (*httptest.ResponseRecorder, []map[string]any) {
		t.Helper()
		req := httptest.NewRequest(http.MethodGet, path, nil)
		req = req.WithContext(tenant.ContextWithTenant(req.Context(), scope))
		response := httptest.NewRecorder()
		handler.ListOrganizationUsers(response, req)
		var payload Envelope[[]map[string]any]
		if response.Code == http.StatusOK {
			if err := json.Unmarshal(response.Body.Bytes(), &payload); err != nil {
				t.Fatal(err)
			}
		}
		return response, payload.Data
	}
	for _, scenario := range []struct {
		path  string
		count int
	}{
		{"/v1/users", 1},
		{"/v1/users?include_inactive=filters", 2},
	} {
		response, rows := list(scenario.path, operator)
		if response.Code != http.StatusOK || len(rows) != scenario.count || rows[0]["id"] != active {
			t.Fatalf("wrong authorized options for %s: %d %s", scenario.path, response.Code, response.Body)
		}
		for _, row := range rows {
			if row["id"] == foreign || len(row) != 5 {
				t.Fatal("picker returned foreign records or fields outside the option")
			}
			for _, key := range []string{"id", "name", "avatar_url", "is_active", "role"} {
				if _, ok := row[key]; !ok {
					t.Fatalf("picker missing %s", key)
				}
			}
		}
	}
	response, _ := list("/v1/users?include_inactive=true", operator)
	if response.Code != http.StatusForbidden {
		t.Fatalf("operator obtained management list: %d", response.Code)
	}
	response, rows := list("/v1/users?include_inactive=true", management)
	if response.Code != http.StatusOK || len(rows) != 2 || rows[0]["email"] != "active@example.test" || rows[0]["home_organization_id"] != b {
		t.Fatalf("authorized management view lost details: %d %s", response.Code, response.Body)
	}

	lookup := func(scope tenant.Context) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodPost, "/v1/users/import-assignees/resolve",
			strings.NewReader(`{"emails":["foreign@example.test","ACTIVE@example.test","inactive@example.test"]}`))
		req = req.WithContext(tenant.ContextWithTenant(req.Context(), scope))
		response := httptest.NewRecorder()
		handler.ResolveImportAssignees(response, req)
		return response
	}
	got := lookup(operator)
	var resolved Envelope[[]*string]
	if err := json.Unmarshal(got.Body.Bytes(), &resolved); got.Code != http.StatusOK || err != nil || len(resolved.Data) != 3 ||
		resolved.Data[0] != nil || resolved.Data[1] == nil || *resolved.Data[1] != active || resolved.Data[2] != nil {
		t.Fatalf("unexpected tenant-scoped positional lookup %d %s (%v)", got.Code, got.Body, err)
	}
	operator.Permissions = nil
	if got := lookup(operator); got.Code != http.StatusForbidden {
		t.Fatalf("lookup without import authority returned %d", got.Code)
	}
}
