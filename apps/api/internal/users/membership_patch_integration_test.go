package users

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/settings"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func TestMembershipPatchSeparationPostgres(t *testing.T) {
	dsn := os.Getenv("VIMOB_MEMBERSHIP_PATCH_TEST_URL")
	if dsn == "" {
		t.Skip("set VIMOB_MEMBERSHIP_PATCH_TEST_URL to the disposable membership fixture")
	}
	target, err := url.Parse(dsn)
	if err != nil || target.Host != "127.0.0.1:65442" || target.Path != "/postgres" ||
		target.RawQuery != "sslmode=disable" || target.User == nil || target.User.Username() != "postgres" {
		t.Fatal("membership test requires the expected loopback fixture")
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
		home      = "34030000-0000-4000-8000-000000000001"
		secondary = "34030000-0000-4000-8000-000000000002"
		member    = "34030000-0000-4000-8000-000000000011"
		actor     = "34030000-0000-4000-8000-000000000012"
	)
	exec := func(query string, args ...any) {
		t.Helper()
		if _, err := database.Pool().Exec(ctx, query, args...); err != nil {
			t.Fatalf("write membership fixture: %v", err)
		}
	}
	exec("insert into public.organizations (id, is_active) values ($1,true), ($2,true)", home, secondary)
	exec(`insert into public.users (id,organization_id,name,email,role,is_active,avatar_url,whatsapp)
		 values($1,$2,'Synthetic member','member@example.test','user',false,'https://example.test/avatar','555...')`, member, home)
	exec(`insert into public.organization_members (organization_id,user_id,role,is_active)
		 values($1,$3,'user',true),($2,$3,'user',true)`, home, secondary, member)

	repo := NewRepository(database, AuthAdminConfig{})
	publisher := &recordingMembershipPublisher{}
	handler := NewHandler(repo, publisher)
	profile := settings.NewRepository(database, settings.ExternalConfig{})
	scope := tenant.Context{OrganizationID: secondary, UserID: actor, MemberRole: "admin"}
	patch := func(payload string) *httptest.ResponseRecorder {
		request := httptest.NewRequest(http.MethodPatch, "/v1/users/"+member, strings.NewReader(payload))
		request.SetPathValue("id", member)
		request = request.WithContext(tenant.ContextWithTenant(ctx, scope))
		response := httptest.NewRecorder()
		handler.UpdateOrganizationUser(response, request)
		return response
	}
	assertState := func(wantName string, wantPhone *string, wantGlobalActive, wantSecondaryActive bool) {
		t.Helper()
		var name, avatar, primary, primaryRole, secondaryRole string
		var phone *string
		var globalActive, primaryActive, secondaryActive bool
		err := database.Pool().QueryRow(ctx, `
			select u.name,u.avatar_url,u.organization_id::text,u.whatsapp,u.is_active,
				home.role,home.is_active,secondary.role,secondary.is_active
			from public.users u
			join public.organization_members home on home.user_id=u.id and home.organization_id=$2::uuid
			join public.organization_members secondary on secondary.user_id=u.id and secondary.organization_id=$3::uuid
			where u.id=$1::uuid
		`, member, home, secondary).Scan(&name, &avatar, &primary, &phone, &globalActive, &primaryRole, &primaryActive, &secondaryRole, &secondaryActive)
		if err != nil {
			t.Fatal(err)
		}
		if name != wantName || avatar != "https://example.test/avatar" || primary != home || globalActive != wantGlobalActive ||
			primaryRole != "user" || !primaryActive || secondaryRole != "manager" || secondaryActive != wantSecondaryActive {
			t.Fatal("global profile, primary membership or secondary membership unexpectedly changed")
		}
		if (wantPhone == nil && phone != nil) || (wantPhone != nil && (phone == nil || *phone != *wantPhone)) {
			t.Fatal("unexpected global WhatsApp after PATCH")
		}
	}

	legacy := patch(`{"updates":{"name":"Unwanted edit","is_active":false}}`)
	if legacy.Code != http.StatusForbidden || !strings.Contains(legacy.Body.String(), "global_profile_fields_forbidden") {
		t.Fatalf("legacy PATCH = %d %s", legacy.Code, legacy.Body)
	}
	roleOnly := patch(`{"updates":{"role":"manager"}}`)
	if roleOnly.Code != http.StatusOK {
		t.Fatalf("role-only PATCH = %d %s", roleOnly.Code, roleOnly.Body)
	}
	var response MutateUserResult
	if err := json.Unmarshal(roleOnly.Body.Bytes(), &response); err != nil || !response.Success || response.User.IsActive {
		t.Fatalf("list-facing activity should reflect global suspension: %v", err)
	}
	if len(publisher.events) != 2 || publisher.events[0].Data["isActive"] != true || publisher.events[0].Data["revoked"] != false {
		t.Fatal("role change must publish the current active membership independently of global suspension")
	}
	phone := "555..."
	assertState("Synthetic member", &phone, false, true)

	exec("update public.users set is_active=true where id=$1", member)
	var update settings.UpdateProfileRequest
	if err := json.NewDecoder(strings.NewReader(`{"name":"Own profile edit"}`)).Decode(&update); err != nil {
		t.Fatal(err)
	}
	var group sync.WaitGroup
	var profileErr error
	var local *httptest.ResponseRecorder
	group.Add(2)
	go func() {
		defer group.Done()
		profileErr = profile.UpdateProfile(ctx, tenant.Context{UserID: member}, update)
	}()
	go func() {
		defer group.Done()
		local = patch(`{"updates":{"is_active":false}}`)
	}()
	group.Wait()
	if profileErr != nil || local.Code != http.StatusOK {
		t.Fatalf("concurrent profile=%v membership=%d %s", profileErr, local.Code, local.Body)
	}
	if len(publisher.events) != 4 || publisher.events[2].Data["isActive"] != false || publisher.events[2].Data["revoked"] != true {
		t.Fatal("explicit membership deactivation must publish the local revocation")
	}
	assertState("Own profile edit", &phone, true, false)

	var clear settings.UpdateProfileRequest
	if err := json.Unmarshal([]byte(`{"whatsapp":null}`), &clear); err != nil {
		t.Fatal(err)
	}
	if err := profile.UpdateProfile(ctx, tenant.Context{UserID: member}, clear); err != nil {
		t.Fatal(err)
	}
	assertState("Own profile edit", nil, true, false)
}
