package users

import (
	"errors"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestMembershipUpdateRejectsLegacyProfileFieldsBeforeWriting(t *testing.T) {
	for _, payload := range []string{
		`{"updates":{"name":"Synthetic profile","is_active":false}}`,
		`{"updates":{"avatar_url":null,"role":"manager"}}`,
		`{"updates":{"whatsapp":null}}`,
	} {
		request := httptest.NewRequest(http.MethodPatch, "/v1/users/member", strings.NewReader(payload))
		request = request.WithContext(tenant.ContextWithTenant(request.Context(), tenant.Context{
			OrganizationID: "20000000-0000-4000-8000-000000000002",
			MemberRole:     "admin",
		}))
		recorder := httptest.NewRecorder()
		Handler{}.UpdateOrganizationUser(recorder, request)
		if recorder.Code != http.StatusForbidden || !strings.Contains(recorder.Body.String(), "global_profile_fields_forbidden") {
			t.Fatalf("membership PATCH = %d %s, want typed 403", recorder.Code, recorder.Body)
		}
	}
}

func TestMembershipUpdatePreservesExplicitFalse(t *testing.T) {
	inactive := false
	input, err := normalizeUpdateUserInput(UpdateUserRequest{Updates: UpdateUserPayload{IsActive: &inactive}})
	if err != nil || input.Role != nil || input.IsActive == nil || *input.IsActive {
		t.Fatalf("normalize explicit false: %#v, %v", input, err)
	}
	if _, err := normalizeUpdateUserInput(UpdateUserRequest{}); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("empty PATCH = %v, want ErrInvalidInput", err)
	}
}

func TestInactiveOrganizationUsersRequireManagementPermission(t *testing.T) {
	repo := Repository{}
	_, err := repo.ListOrganizationUsers(t.Context(), tenant.Context{
		UserID:         "10000000-0000-0000-0000-000000000001",
		OrganizationID: "20000000-0000-0000-0000-000000000002",
		MemberRole:     "user",
	}, OrganizationUserListManagement)

	if !errors.Is(err, tenant.ErrOrganizationAccessDenied) {
		t.Fatalf("ListOrganizationUsers() error = %v, want organization access denied", err)
	}
}

func TestInactiveUserFiltersRequireRelevantVisibilityPermission(t *testing.T) {
	tests := []struct {
		name        string
		permissions []string
		want        bool
	}{
		{name: "lead organization", permissions: []string{"lead_view_all"}, want: true},
		{name: "lead team", permissions: []string{"lead_view_team"}, want: true},
		{name: "property catalog", permissions: []string{"property_view"}, want: true},
		{name: "unrelated permission", permissions: []string{"schedule_view"}, want: false},
	}

	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			got := canListInactiveUserFilters(tenant.Context{
				UserID:         "10000000-0000-0000-0000-000000000001",
				OrganizationID: "20000000-0000-0000-0000-000000000002",
				MemberRole:     "user",
				Permissions:    test.permissions,
			})
			if got != test.want {
				t.Fatalf("canListInactiveUserFilters() = %v, want %v", got, test.want)
			}
		})
	}
}

func TestListOrganizationUsersRejectsInvalidInactiveFlag(t *testing.T) {
	request := httptest.NewRequest(http.MethodGet, "/v1/users?include_inactive=invalid", nil)
	request = request.WithContext(tenant.ContextWithTenant(request.Context(), tenant.Context{
		UserID:         "10000000-0000-0000-0000-000000000001",
		OrganizationID: "20000000-0000-0000-0000-000000000002",
		MemberRole:     "admin",
	}))
	recorder := httptest.NewRecorder()

	Handler{}.ListOrganizationUsers(recorder, request)

	if recorder.Code != http.StatusBadRequest {
		t.Fatalf("status = %d, want %d", recorder.Code, http.StatusBadRequest)
	}
	if !strings.Contains(recorder.Body.String(), "invalid_user_input") {
		t.Fatalf("response body = %q, want invalid_user_input", recorder.Body.String())
	}
}

func TestMembershipDeletionLifecycleContract(t *testing.T) {
	_, testFile, _, ok := runtime.Caller(0)
	if !ok {
		t.Fatal("could not resolve test file")
	}
	repositoryRoot := filepath.Clean(filepath.Join(filepath.Dir(testFile), "..", "..", "..", ".."))

	read := func(relativePath string) string {
		t.Helper()
		payload, err := os.ReadFile(filepath.Join(repositoryRoot, relativePath))
		if err != nil {
			t.Fatalf("read %s: %v", relativePath, err)
		}
		return string(payload)
	}

	migration := read(filepath.Join("supabase", "migrations", "20260827000000_distinguish_disabled_and_deleted_organization_members.sql"))
	assignmentSerializationMigration := read(filepath.Join("supabase", "migrations", "20260905154916_serialize_user_assignment_with_membership_lifecycle.sql"))
	repository := read(filepath.Join("apps", "api", "internal", "users", "repository.go"))
	invitation := read(filepath.Join("apps", "api", "internal", "admin", "invitation_accept.go"))

	if !strings.Contains(migration, "add column if not exists deleted_at timestamptz") {
		t.Fatal("membership migration must add the deletion marker")
	}
	if !strings.Contains(migration, "as restrictive") || !strings.Contains(migration, "private.is_org_member(organization_id)") {
		t.Fatal("membership migration must enforce active membership across tenant RLS policies")
	}
	if !strings.Contains(repository, "and om.deleted_at is null") {
		t.Fatal("organization user reads must hide explicitly deleted memberships")
	}
	if !strings.Contains(repository, "deleted_at = now()") {
		t.Fatal("DELETE must tombstone the organization membership")
	}
	if !strings.Contains(repository, "responsible_user_id is null and created_by = $2::uuid") {
		t.Fatal("DELETE must transfer legacy properties whose responsibility falls back to the creator")
	}
	if !strings.Contains(repository, "or corretor_id = $2::uuid") ||
		!strings.Contains(repository, "nullif(btrim(cadastrado_por), '') = $2") {
		t.Fatal("DELETE must transfer mutable canonical and legacy property responsibility fields")
	}
	if !strings.Contains(invitation, "deleted_at = null") {
		t.Fatal("accepting a new invitation must restore a tombstoned membership")
	}
	if !strings.Contains(repository, "syncCanonicalUserAccess") ||
		!strings.Contains(repository, "organization_id = selected_state.organization_id") ||
		strings.Contains(repository, "is_active = selected_state.organization_id is not null") {
		t.Fatal("membership changes must update the canonical organization without deriving global account suspension from membership state")
	}
	if strings.Contains(repository, "public.users current_user") {
		t.Fatal("canonical access synchronization must not use the reserved current_user keyword as a SQL alias")
	}
	if !strings.Contains(repository, "func lockCanonicalUserAccess") || !strings.Contains(repository, "for update") {
		t.Fatal("membership lifecycle writes must serialize the canonical user access state")
	}
	if strings.Count(assignmentSerializationMigration, "for key share") < 3 ||
		!strings.Contains(assignmentSerializationMigration, "membership.deleted_at is null") {
		t.Fatal("assignment guards must wait for user lifecycle writes and reject tombstoned memberships")
	}
}
