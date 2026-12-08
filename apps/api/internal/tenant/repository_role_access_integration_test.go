package tenant

import (
	"context"
	"crypto/rand"
	"encoding/hex"
	"errors"
	"net/url"
	"os"
	"reflect"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

func TestRoleDeactivationRevalidatesCachedAccessAcrossOrganizations(t *testing.T) {
	if os.Getenv("VIMOB_RUN_TENANT_ROLE_DB_TESTS") != "LOCAL_WRITE_TEST" {
		t.Skip("set VIMOB_RUN_TENANT_ROLE_DB_TESTS=LOCAL_WRITE_TEST for an isolated local PostgreSQL regression")
	}
	adminURL := strings.TrimSpace(os.Getenv("TENANT_ROLE_TEST_ADMIN_URL"))
	parsed, err := url.Parse(adminURL)
	if err != nil || parsed.User == nil || parsed.User.Username() != "postgres" ||
		(parsed.Hostname() != "127.0.0.1" && parsed.Hostname() != "localhost") ||
		parsed.Path != "/postgres" {
		t.Fatal("tenant role test requires a loopback postgres admin database URL")
	}
	ctx, cancel := context.WithTimeout(t.Context(), 30*time.Second)
	defer cancel()
	admin, err := dbpkg.NewPostgres(ctx, dbpkg.Config{URL: adminURL, MaxConns: 2, HealthTimeout: 3 * time.Second})
	if err != nil {
		t.Fatalf("open isolated test postgres: %v", err)
	}
	t.Cleanup(admin.Close)
	database := admin
	if os.Getenv("VIMOB_TENANT_ROLE_MEMORY_FIXTURE") == "1" {
		var marker bool
		if err := database.Pool().QueryRow(ctx, "select to_regnamespace('vimob_tenant_role_test_fixture') is not null").Scan(&marker); err != nil || !marker {
			t.Fatal("missing disposable tenant role fixture marker")
		}
	} else {
		var suffix [8]byte
		if _, err := rand.Read(suffix[:]); err != nil {
			t.Fatalf("generate isolated database name: %v", err)
		}
		databaseName := "vimob_tenant_roles_" + hex.EncodeToString(suffix[:])
		if _, err := admin.Pool().Exec(ctx, "create database "+databaseName); err != nil {
			t.Fatalf("create isolated database: %v", err)
		}
		t.Cleanup(func() {
			cleanupCtx, cleanupCancel := context.WithTimeout(context.Background(), 10*time.Second)
			defer cleanupCancel()
			if _, err := admin.Pool().Exec(cleanupCtx, "drop database "+databaseName+" with (force)"); err != nil {
				t.Errorf("drop isolated database %s: %v", databaseName, err)
			}
		})
		parsed.Path = "/" + databaseName
		database, err = dbpkg.NewPostgres(ctx, dbpkg.Config{URL: parsed.String(), MaxConns: 4, HealthTimeout: 3 * time.Second})
		if err != nil {
			t.Fatalf("open isolated database: %v", err)
		}
		t.Cleanup(database.Close)
	}
	for _, statement := range strings.Split(tenantRoleTestSchema, ";") {
		statement = strings.TrimSpace(statement)
		if statement == "" {
			continue
		}
		if _, err := database.Pool().Exec(ctx, statement); err != nil {
			t.Fatalf("prepare isolated role schema: %v", err)
		}
	}
	const (
		userID = "11111111-1111-4111-8111-111111111111"
		orgA   = "22222222-2222-4222-8222-222222222222"
		orgB   = "33333333-3333-4333-8333-333333333333"
		roleA  = "44444444-4444-4444-8444-444444444444"
		roleB  = "55555555-5555-4555-8555-555555555555"
	)
	fixtures := []struct {
		query string
		args  []any
	}{
		{`insert into public.users (id, role, organization_id) values ($1::uuid, 'user', $2::uuid)`, []any{userID, orgA}},
		{`insert into public.organizations (id, name) values ($1::uuid, 'A'), ($2::uuid, 'B')`, []any{orgA, orgB}},
		{`insert into public.organization_members (organization_id, user_id) values ($1::uuid, $3::uuid), ($2::uuid, $3::uuid)`, []any{orgA, orgB, userID}},
		{`insert into public.organization_roles (id, organization_id) values ($1::uuid, $3::uuid), ($2::uuid, $4::uuid)`, []any{roleA, roleB, orgA, orgB}},
		{`insert into public.available_permissions (id, key) values (1, $1)`, []any{permissions.UsersManage}},
		{`insert into public.organization_role_permissions (organization_id, role_id, permission_id) values ($1::uuid, $3::uuid, 1), ($2::uuid, $4::uuid, 1)`, []any{orgA, orgB, roleA, roleB}},
		{`insert into public.user_organization_roles (organization_id, user_id, role_id) values ($1::uuid, $3::uuid, $4::uuid), ($2::uuid, $3::uuid, $5::uuid)`, []any{orgA, orgB, userID, roleA, roleB}},
	}
	for _, fixture := range fixtures {
		if _, err := database.Pool().Exec(ctx, fixture.query, fixture.args...); err != nil {
			t.Fatalf("insert two-organization role fixture: %v", err)
		}
	}
	repo := NewRepository(database)
	assertAccess := func(organizationID string, want bool) {
		t.Helper()
		resolved, err := repo.Resolve(ctx, userID, organizationID)
		if err != nil {
			t.Fatalf("resolve organization %s: %v", organizationID, err)
		}
		if got := resolved.HasPermission(permissions.UsersManage); got != want {
			t.Fatalf("organization %s users_manage = %v, want %v", organizationID, got, want)
		}
	}
	assertAccess(orgA, true)
	assertAccess(orgB, true)
	if _, err := database.Pool().Exec(ctx, `update public.organization_roles set is_active = false where id = $1::uuid`, roleA); err != nil {
		t.Fatalf("deactivate role A: %v", err)
	}
	// Both context entries remain inside their five-second cache TTL.
	assertAccess(orgA, false)
	assertAccess(orgB, true)
	if _, err := database.Pool().Exec(ctx, `update public.organization_roles set is_active = true where id = $1::uuid`, roleA); err != nil {
		t.Fatalf("reactivate role A: %v", err)
	}
	assertAccess(orgA, true)
	if _, err := database.Pool().Exec(ctx, `update public.organization_members set is_active = false where organization_id = $1::uuid`, orgA); err != nil {
		t.Fatalf("deactivate membership A: %v", err)
	}
	if _, err := repo.Resolve(ctx, userID, orgA); !errors.Is(err, ErrOrganizationAccessDenied) {
		t.Fatalf("inactive membership A must be denied, got %v", err)
	}
	assertAccess(orgB, true)

	assertColdParity := func(t *testing.T, actorID, organizationID string, wantErr error) (Context, int64) {
		t.Helper()
		coldRepo := NewRepository(database)
		before := database.Pool().Stat().AcquireCount()
		cold, coldErr := coldRepo.Resolve(ctx, actorID, organizationID)
		acquires := database.Pool().Stat().AcquireCount() - before
		tx, err := database.Pool().Begin(ctx)
		if err != nil {
			t.Fatal(err)
		}
		defer tx.Rollback(ctx)
		inTx, inTxErr := coldRepo.ResolveInTx(ctx, tx, actorID, organizationID)
		if !errors.Is(coldErr, wantErr) || !errors.Is(inTxErr, wantErr) {
			t.Fatalf("cold error %v, in-transaction error %v, want %v", coldErr, inTxErr, wantErr)
		}
		if wantErr != nil {
			return Context{}, acquires
		}
		normalizeScopes := func(resolved Context) Context {
			resolved = cloneContext(resolved)
			slices.Sort(resolved.LedTeamIDs)
			slices.Sort(resolved.LedUserIDs)
			slices.Sort(resolved.LedPipelineIDs)
			return resolved
		}
		if !reflect.DeepEqual(normalizeScopes(cold), normalizeScopes(inTx)) {
			t.Fatalf("cold context %#v differs from in-transaction context %#v", cold, inTx)
		}
		return cold, acquires
	}
	t.Run("cold explicit member snapshot matches transaction", func(t *testing.T) {
		const (
			teamID     = "66666666-6666-4666-8666-666666666666"
			pipelineID = "77777777-7777-4777-8777-777777777777"
			brokerID   = "88888888-8888-4888-8888-888888888888"
		)
		for _, statement := range []struct {
			query string
			args  []any
		}{
			{`update public.organizations set logo_url='https://example.invalid/logo', subscription_status='overdue', subscription_type='paid', billing_grace_until='2027-01-01T00:00:00Z' where id=$1`, []any{orgB}},
			{`insert into public.organization_modules values ($1,' CRM ',true),($1,'crm',true),($1,'whatsapp',true),($1,'agenda',false),($2,'settings',true)`, []any{orgB, orgA}},
			{`insert into public.user_permission_overrides values ($1,$2,'settings_users',false)`, []any{orgB, userID}},
			{`insert into public.users (id,role,organization_id) values ($1,'user',$2)`, []any{brokerID, orgA}},
			{`insert into public.organization_members (organization_id,user_id) values ($1,$2)`, []any{orgB, brokerID}},
			{`insert into public.teams (id,organization_id) values ($1,$2)`, []any{teamID, orgB}},
			{`insert into public.team_members (team_id,organization_id,user_id,is_leader) values ($1,$2,$3,true),($1,$2,$4,false)`, []any{teamID, orgB, userID, brokerID}},
			{`insert into public.pipelines (id,organization_id) values ($1,$2)`, []any{pipelineID, orgB}},
			{`insert into public.team_pipelines (team_id,organization_id,pipeline_id) values ($1,$2,$3)`, []any{teamID, orgB, pipelineID}},
		} {
			if _, err := database.Pool().Exec(ctx, statement.query, statement.args...); err != nil {
				t.Fatal(err)
			}
		}
		cold, acquires := assertColdParity(t, userID, orgB, nil)
		if acquires != 2 {
			t.Fatalf("cold explicit resolution acquired %d connections, want two (profile and current membership)", acquires)
		}
		if !cold.IsTeamLeader || !slices.Contains(cold.LedUserIDs, brokerID) || !slices.Contains(cold.LedPipelineIDs, pipelineID) ||
			!slices.Equal(cold.EnabledModules, []string{"crm", "whatsapp"}) || cold.HasPermission(permissions.UsersManage) || cold.BillingGraceUntil == nil {
			t.Fatalf("fixture did not exercise current leadership, scoped modules, billing and override: %#v", cold)
		}
	})
	t.Run("cold explicit member deny matches transaction", func(t *testing.T) {
		assertColdParity(t, userID, orgA, ErrOrganizationAccessDenied)
		assertColdParity(t, roleA, orgB, ErrUserProfileNotFound)
	})
	t.Run("member profile read saves one acquisition and keeps access checks", func(t *testing.T) {
		want, err := NewRepository(database).Resolve(ctx, userID, orgB)
		if err != nil {
			t.Fatal(err)
		}
		candidate := NewRepository(database).WithMemberProfileRead()
		for _, state := range []string{"cold", "warm"} {
			before := database.Pool().Stat().AcquireCount()
			got, err := candidate.Resolve(ctx, userID, orgB)
			if err != nil || !reflect.DeepEqual(got, want) {
				t.Fatalf("%s member profile context %#v (%v), want %#v", state, got, err, want)
			}
			if acquired := database.Pool().Stat().AcquireCount() - before; acquired != 1 {
				t.Fatalf("%s member profile resolution acquired %d connections, want one", state, acquired)
			}
		}
		if _, err := candidate.Resolve(ctx, userID, orgA); !errors.Is(err, ErrOrganizationAccessDenied) {
			t.Fatalf("inactive organization A membership must still be denied, got %v", err)
		}
		if _, err := candidate.Resolve(ctx, roleA, orgB); !errors.Is(err, ErrUserProfileNotFound) {
			t.Fatalf("absent profile must still be distinguished from missing membership, got %v", err)
		}
		if _, err := database.Pool().Exec(ctx, `delete from public.user_permission_overrides where organization_id=$1 and user_id=$2 and permission_key='settings_users'`, orgB, userID); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if _, err := database.Pool().Exec(ctx, `insert into public.user_permission_overrides values ($1,$2,'settings_users',false)`, orgB, userID); err != nil {
				t.Error(err)
			}
		})
		got, err := candidate.Resolve(ctx, userID, orgB)
		if err != nil || !got.HasPermission(permissions.UsersManage) {
			t.Fatalf("warm Agenda resolver must read current overrides, got %#v (%v)", got, err)
		}
	})
	t.Run("conflicting aliases deny consistently on cold, warm, and transaction paths", func(t *testing.T) {
		if _, err := database.Pool().Exec(ctx, `insert into public.user_permission_overrides values ($1,$2,'users_manage',true)`, orgB, userID); err != nil {
			t.Fatal(err)
		}
		t.Cleanup(func() {
			if _, err := database.Pool().Exec(ctx, `delete from public.user_permission_overrides where organization_id=$1 and user_id=$2 and permission_key='users_manage'`, orgB, userID); err != nil {
				t.Error(err)
			}
		})
		cold, acquires := assertColdParity(t, userID, orgB, nil)
		if cold.HasPermission(permissions.UsersManage) || acquires != 2 {
			t.Fatalf("cold conflicting override must deny without a legacy retry: %#v (%d acquisitions)", cold.Permissions, acquires)
		}
		candidate := NewRepository(database).WithMemberProfileRead()
		for _, state := range []string{"cold", "warm"} {
			got, err := candidate.Resolve(ctx, userID, orgB)
			if err != nil || got.HasPermission(permissions.UsersManage) || got.HasPermission("settings_users") {
				t.Fatalf("%s conflicting override decision: %#v (%v)", state, got.Permissions, err)
			}
		}
	})
	t.Run("member profile read falls back for a super-admin even with membership", func(t *testing.T) {
		const superID = "99999999-9999-4999-8999-999999999999"
		if _, err := database.Pool().Exec(ctx, `insert into public.users (id,role,organization_id) values ($1,'super_admin',$2)`, superID, orgB); err != nil {
			t.Fatal(err)
		}
		if _, err := database.Pool().Exec(ctx, `insert into public.organization_members (organization_id,user_id) values ($1,$2)`, orgB, superID); err != nil {
			t.Fatal(err)
		}
		want, err := NewRepository(database).Resolve(ctx, superID, orgB)
		if err != nil || !want.IsSuperAdmin {
			t.Fatalf("super-admin fixture failed: %#v (%v)", want, err)
		}
		candidate := NewRepository(database).WithMemberProfileRead()
		got, err := candidate.Resolve(ctx, superID, orgB)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("super-admin context %#v (%v), want %#v", got, err, want)
		}
		if _, err := database.Pool().Exec(ctx, `update public.users set is_active=false where id=$1`, superID); err != nil {
			t.Fatal(err)
		}
		if _, err := candidate.Resolve(ctx, superID, orgB); !errors.Is(err, ErrUserInactive) {
			t.Fatalf("inactive profile must still be distinguished, got %v", err)
		}
		if _, err := database.Pool().Exec(ctx, `update public.users set is_active=true, role='' where id=$1`, superID); err != nil {
			t.Fatal(err)
		}
		want, err = NewRepository(database).Resolve(ctx, superID, orgB)
		if err != nil || want.UserRole != "" || want.IsSuperAdmin {
			t.Fatalf("empty role fixture failed: %#v (%v)", want, err)
		}
		got, err = NewRepository(database).WithMemberProfileRead().Resolve(ctx, superID, orgB)
		if err != nil || !reflect.DeepEqual(got, want) {
			t.Fatalf("empty role context %#v (%v), want %#v", got, err, want)
		}
		if _, err := database.Pool().Exec(ctx, `alter table public.users alter column role drop not null`); err != nil {
			t.Fatal(err)
		}
		if _, err := database.Pool().Exec(ctx, `update public.users set role=null where id=$1`, superID); err != nil {
			t.Fatal(err)
		}
		if _, err := NewRepository(database).WithMemberProfileRead().Resolve(ctx, superID, orgB); !errors.Is(err, ErrTenantResolutionUnhealthy) {
			t.Fatalf("null role must preserve the original profile scan error, got %v", err)
		}
	})
	t.Run("older schema keeps the existing cold fallback", func(t *testing.T) {
		if _, err := database.Pool().Exec(ctx, `alter table public.user_permission_overrides rename to synthetic_old_permission_overrides`); err != nil {
			t.Fatal(err)
		}
		if _, err := repo.readMemberContext(ctx, userID, orgB, true); !isUndefinedSchemaError(err) {
			t.Fatalf("expected combined read to see the missing schema, got %v", err)
		}
		cold, _ := assertColdParity(t, userID, orgB, nil)
		if !cold.HasPermission(permissions.UsersManage) {
			t.Fatal("older schema lost the active role grant")
		}
		candidate, err := NewRepository(database).WithMemberProfileRead().Resolve(ctx, userID, orgB)
		if err != nil || !reflect.DeepEqual(candidate, cold) {
			t.Fatalf("member profile read legacy fallback %#v (%v), want %#v", candidate, err, cold)
		}
	})
}

// Match the membership epoch columns required by both fresh and cached tenant
// resolution (20261009030225_membership_access_generation.sql).
const tenantRoleTestSchema = `
create table public.users (id uuid primary key, role text not null, organization_id uuid, is_active boolean not null default true);
create table public.organizations (id uuid primary key, name text not null, logo_url text, is_active boolean not null default true, subscription_status text default 'active', subscription_type text default 'free', trial_ends_at timestamptz, billing_grace_until timestamptz);
create table public.organization_members (organization_id uuid not null, user_id uuid not null, role text not null default 'user', is_active boolean not null default true, deleted_at timestamptz, membership_generation bigint not null default 1, primary key (organization_id, user_id));
create table public.organization_modules (organization_id uuid not null, module_name text not null, is_enabled boolean not null default true);
create table public.organization_roles (id uuid primary key, organization_id uuid not null, is_active boolean not null default true);
create table public.available_permissions (id integer primary key, key text not null);
create table public.organization_role_permissions (organization_id uuid not null, role_id uuid not null, permission_id integer not null);
create table public.user_organization_roles (organization_id uuid not null, user_id uuid not null, role_id uuid not null, is_active boolean not null default true);
create table public.user_permission_overrides (organization_id uuid not null, user_id uuid not null, permission_key text not null, allowed boolean not null);
create table public.teams (id uuid primary key, organization_id uuid not null, is_active boolean not null default true);
create table public.team_members (team_id uuid not null, organization_id uuid not null, user_id uuid not null, membership_generation bigint not null default 1, is_active boolean not null default true, is_leader boolean not null default false);
create table public.pipelines (id uuid primary key, organization_id uuid not null, is_active boolean not null default true);
create table public.team_pipelines (team_id uuid not null, organization_id uuid not null, pipeline_id uuid not null);
`
