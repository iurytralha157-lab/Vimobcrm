package users

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strconv"
	"strings"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/realtime"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type Handler struct {
	repo      Repository
	publisher realtime.Publisher
}

func NewHandler(repo Repository, publishers ...realtime.Publisher) Handler {
	publisher := realtime.Publisher(realtime.NoopPublisher{})
	if len(publishers) > 0 && publishers[0] != nil {
		publisher = publishers[0]
	}
	return Handler{repo: repo, publisher: publisher}
}

func (handler Handler) ListUserOrganizations(w http.ResponseWriter, r *http.Request) {
	user, ok := httpserver.UserFromContext(r.Context())
	if !ok || user.ID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	items, err := handler.repo.ListUserOrganizations(r.Context(), user.ID)
	if err != nil {
		writeUserError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]UserOrganization]{Data: items})
}

func (handler Handler) ListOrganizationUsers(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	listScope := OrganizationUserListActive
	if rawValue := strings.TrimSpace(r.URL.Query().Get("include_inactive")); rawValue != "" {
		if strings.EqualFold(rawValue, string(OrganizationUserListFilters)) {
			listScope = OrganizationUserListFilters
		} else {
			parsedValue, err := strconv.ParseBool(rawValue)
			if err != nil {
				writeUserError(w, r, ErrInvalidInput)
				return
			}
			if parsedValue {
				listScope = OrganizationUserListManagement
			}
		}
	}

	users, err := handler.repo.ListOrganizationUsers(r.Context(), tenantContext, listScope)
	if err != nil {
		writeUserError(w, r, err)
		return
	}
	if listScope == OrganizationUserListManagement {
		httpserver.WriteJSON(w, http.StatusOK, Envelope[[]User]{Data: users})
		return
	}
	options := make([]OrganizationUserOption, 0, len(users))
	for _, user := range users {
		options = append(options, OrganizationUserOption{
			ID: user.ID, Name: user.Name, AvatarURL: user.AvatarURL, Role: user.Role, IsActive: user.IsActive,
		})
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]OrganizationUserOption]{Data: options})
}

func (handler Handler) ResolveImportAssignees(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request struct {
		Emails []string `json:"emails"`
	}
	if err := httpserver.DecodeJSON(w, r, &request, httpserver.DefaultJSONBodyLimit); err != nil {
		return
	}
	ids, err := handler.repo.ResolveImportAssignees(r.Context(), tenantContext, request.Emails)
	if err != nil {
		writeUserError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]*string]{Data: ids})
}

func (handler Handler) CreateOrganizationUser(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request CreateUserRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}

	input, err := normalizeCreateUserInput(request)
	if err != nil {
		writeUserError(w, r, err)
		return
	}

	result, err := handler.repo.CreateOrganizationUser(r.Context(), tenantContext, input)
	if err != nil {
		writeUserError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusCreated, result)
}

func (handler Handler) UpdateOrganizationUser(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request UpdateUserRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}

	input, err := normalizeUpdateUserInput(request)
	if err != nil {
		writeUserError(w, r, err)
		return
	}

	user, err := handler.repo.UpdateOrganizationUser(r.Context(), tenantContext, r.PathValue("id"), input)
	if err != nil {
		writeUserError(w, r, err)
		return
	}
	handler.publishOrganizationMembershipChanged(tenantContext, user.ID, user.Role, user.membershipActive, false)

	httpserver.WriteJSON(w, http.StatusOK, MutateUserResult{Success: true, User: user})
}

func (handler Handler) GetDeleteUserImpact(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	impact, err := handler.repo.GetDeleteUserImpact(r.Context(), tenantContext, r.PathValue("id"))
	if err != nil {
		writeUserError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[DeleteUserImpact]{Data: impact})
}

func (handler Handler) DeleteOrganizationUser(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request DeleteUserRequest
	if err := decodeOptionalJSON(w, r, &request); err != nil {
		return
	}

	input, err := normalizeDeleteUserInput(request)
	if err != nil {
		writeUserError(w, r, err)
		return
	}

	result, err := handler.repo.DeleteOrganizationUser(r.Context(), tenantContext, r.PathValue("id"), input)
	if err != nil {
		writeUserError(w, r, err)
		return
	}
	targetUserID, _ := normalizeUUID(r.PathValue("id"))
	handler.publishOrganizationMembershipChanged(
		tenantContext,
		targetUserID,
		"",
		false,
		true,
	)

	httpserver.WriteJSON(w, http.StatusOK, result)
}

func (handler Handler) publishOrganizationMembershipChanged(
	tenantContext tenant.Context,
	targetUserID string,
	memberRole string,
	isActive bool,
	deleted bool,
) {
	if handler.publisher == nil {
		return
	}

	data := map[string]any{
		"targetUserId":    targetUserID,
		"changedByUserId": tenantContext.UserID,
		"isActive":        isActive,
		"deleted":         deleted,
		"revoked":         deleted || !isActive,
	}
	if normalizedRole := strings.TrimSpace(memberRole); normalizedRole != "" {
		data["memberRole"] = normalizedRole
	}

	handler.publisher.Publish(realtime.NewTargetedEvent(
		realtime.EventAccessMembershipChanged,
		tenantContext.OrganizationID,
		targetUserID,
		data,
	))

	changeKind := "membership_updated"
	if deleted {
		changeKind = "deleted"
	} else if !isActive {
		changeKind = "deactivated"
	}
	handler.publisher.Publish(realtime.NewEvent(
		realtime.EventOrganizationUsersChanged,
		tenantContext.OrganizationID,
		tenantContext.UserID,
		map[string]any{
			"targetUserId": targetUserID,
			"changeKind":   changeKind,
		},
	))
}

func (handler Handler) ListSummaries(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	ids := parseSummaryIDs(r)
	if len(ids) > maxSummaryIDs {
		writeUserError(w, r, fmt.Errorf("%w: too many user ids", ErrInvalidInput))
		return
	}

	summaries, err := handler.repo.ListSummaries(r.Context(), tenantContext, ids)
	if err != nil {
		writeUserError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, map[string][]Summary{"data": summaries})
}

func decodeOptionalJSON(w http.ResponseWriter, r *http.Request, target any) error {
	if r.Body == nil || r.ContentLength == 0 {
		return nil
	}

	decoder := json.NewDecoder(http.MaxBytesReader(w, r.Body, 1<<20))
	decoder.DisallowUnknownFields()
	if err := decoder.Decode(target); err != nil {
		if errors.Is(err, io.EOF) {
			return nil
		}
		httpserver.WriteError(w, r, http.StatusBadRequest, "invalid_json", "Request body is invalid.")
		return err
	}

	return nil
}

func parseSummaryIDs(r *http.Request) []string {
	values := r.URL.Query()
	ids := []string{}
	for _, raw := range values["id"] {
		ids = append(ids, splitSummaryIDs(raw)...)
	}
	for _, raw := range values["ids"] {
		ids = append(ids, splitSummaryIDs(raw)...)
	}

	return ids
}

func splitSummaryIDs(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			out = append(out, part)
		}
	}

	return out
}

func writeUserError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrGlobalProfileFields):
		httpserver.WriteError(w, r, http.StatusForbidden, "global_profile_fields_forbidden", "Profile fields can be changed by the account holder through profile settings.")
	case errors.Is(err, ErrInvalidInput):
		httpserver.WriteError(w, r, http.StatusBadRequest, "invalid_user_input", err.Error())
	case errors.Is(err, ErrUserNotFound):
		httpserver.WriteError(w, r, http.StatusNotFound, "user_not_found", "User was not found.")
	case errors.Is(err, ErrUserTeamMembershipChanged):
		httpserver.WriteError(w, r, http.StatusConflict, "user_team_membership_changed", "As equipes deste usuário mudaram durante a exclusão. Atualize a página e tente novamente.")
	case errors.Is(err, ErrUserConflict):
		httpserver.WriteError(w, r, http.StatusConflict, "user_conflict", "User already exists.")
	case errors.Is(err, ErrAuthAdminNotConfigured):
		httpserver.WriteError(w, r, http.StatusInternalServerError, "auth_admin_not_configured", "Auth admin is not configured.")
	case errors.Is(err, ErrAuthAdminOperation):
		httpserver.WriteError(w, r, http.StatusBadGateway, "auth_admin_operation_failed", "Auth admin operation failed.")
	case errors.Is(err, ErrInvitationRequired):
		httpserver.WriteError(w, r, http.StatusConflict, "invitation_required", "Envie um convite por e-mail para adicionar o usuario.")
	case errors.Is(err, tenant.ErrOrganizationAccessDenied):
		httpserver.WriteError(w, r, http.StatusForbidden, "permission_denied", "You do not have permission to perform this action.")
	default:
		slog.Error("user operation failed", "error", err)
		httpserver.WriteError(w, r, http.StatusInternalServerError, "user_operation_failed", "Unable to complete user operation.")
	}
}
