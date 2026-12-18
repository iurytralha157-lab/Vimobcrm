package settings

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"strings"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/realtime"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	authpkg "github.com/vimob-crm/vimob-crm/packages/auth"
)

type Handler struct {
	repo      Repository
	publisher realtime.Publisher
}

const maxSettingsImageUploadBytes = 10 << 20

var errPasswordChangeSourceMismatch = errors.New("password change source does not match authentication method")

func NewHandler(repo Repository, publishers ...realtime.Publisher) Handler {
	publisher := realtime.Publisher(realtime.NoopPublisher{})
	if len(publishers) > 0 && publishers[0] != nil {
		publisher = publishers[0]
	}
	return Handler{repo: repo, publisher: publisher}
}

func (handler Handler) PublicSystemSettings(w http.ResponseWriter, r *http.Request) {
	settings, err := handler.repo.PublicSystemSettings(r.Context())
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: settings})
}

func (handler Handler) PublicPushConfig(w http.ResponseWriter, _ *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	httpserver.WriteJSON(w, http.StatusOK, Envelope[PublicPushConfig]{Data: handler.repo.PublicPushConfig()})
}

func (handler Handler) UpdateProfile(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	defer r.Body.Close()
	var request UpdateProfileRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	if err := handler.repo.UpdateProfile(r.Context(), tenantContext, request); err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) UploadProfileAvatar(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	contentType, size, body, cleanup, err := parseImageUpload(w, r)
	if cleanup != nil {
		defer cleanup()
	}
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	uploaded, err := handler.repo.UploadProfileAvatar(r.Context(), tenantContext, contentType, size, body)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	organizations, audienceErr := handler.repo.profileAvatarOrganizations(r.Context(), tenantContext.UserID)
	if audienceErr != nil {
		// The photo is already saved; an unavailable realtime read must not make
		// the client retry the upload or expose database details in a log.
		slog.Warn("profile avatar realtime audience unavailable")
	} else {
		handler.publishProfileAvatarChanged(tenantContext.UserID, organizations)
	}

	httpserver.WriteJSON(w, http.StatusCreated, Envelope[AssetUpload]{Data: uploaded})
}

func (handler Handler) UpdateOrganization(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request UpdateOrganizationRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	if err := handler.repo.UpdateOrganization(r.Context(), tenantContext, request); err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) UpdatePropertySettings(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request UpdatePropertySettingsRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	result, err := handler.repo.UpdatePropertySettings(r.Context(), tenantContext, request)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, result)
}

func (handler Handler) UploadOrganizationLogo(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	contentType, size, body, cleanup, err := parseImageUpload(w, r)
	if cleanup != nil {
		defer cleanup()
	}
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	uploaded, err := handler.repo.UploadOrganizationLogo(r.Context(), tenantContext, contentType, size, body)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusCreated, Envelope[AssetUpload]{Data: uploaded})
}

func (handler Handler) ChangePassword(w http.ResponseWriter, r *http.Request) {
	authenticatedUser, ok := httpserver.UserFromContext(r.Context())
	if !ok || authenticatedUser.ID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	defer r.Body.Close()
	var request ChangePasswordRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	source, err := passwordChangeSourceForSession(authenticatedUser, request.Source)
	if err != nil {
		if errors.Is(err, errPasswordChangeSourceMismatch) {
			httpserver.WriteError(w, r, http.StatusForbidden, "password_change_source_mismatch", "Password change source does not match the authenticated session.")
			return
		}
		writeSettingsError(w, r, err)
		return
	}
	request.Source = source
	tenantContext := tenant.Context{UserID: authenticatedUser.ID}

	result, err := handler.repo.ChangePassword(r.Context(), tenantContext, r.Header.Get("Authorization"), request)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, result)
}

func passwordChangeSourceForSession(user authpkg.User, rawSource string) (string, error) {
	source, ok := normalizePasswordChangeSource(rawSource)
	if !ok {
		return "", ErrInvalidInput
	}

	if user.IsPasswordRecovery() != (source == authpkg.AuthenticationMethodRecovery) {
		return "", errPasswordChangeSourceMismatch
	}

	return source, nil
}

func (handler Handler) PasswordStatus(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	status, err := handler.repo.PasswordStatus(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[PasswordStatus]{Data: status})
}

func (handler Handler) ListAPIKeys(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	items, err := handler.repo.ListAPIKeys(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]APIKey]{Data: items})
}

func (handler Handler) ListOrganizationModules(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	items, err := handler.repo.ListOrganizationModules(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]OrganizationModule]{Data: items})
}

func (handler Handler) ShowSetupGuideProgress(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	progress, err := handler.repo.GetSetupGuideProgress(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[SetupGuideProgress]{Data: progress})
}

func (handler Handler) UpdateSetupGuideProgress(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	defer r.Body.Close()
	var request UpdateSetupGuideProgressRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}

	progress, err := handler.repo.UpdateSetupGuideProgress(r.Context(), tenantContext, request)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[SetupGuideProgress]{Data: progress})
}

func (handler Handler) SavePushToken(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request PushTokenRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	result, err := handler.repo.SavePushToken(r.Context(), tenantContext, request)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, result)
}

func (handler Handler) ListPushDevices(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	devices, err := handler.repo.ListPushDevices(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]any{"data": devices})
}

func (handler Handler) DeactivatePushToken(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}

	defer r.Body.Close()
	var request DeactivatePushTokenRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	if err := handler.repo.DeactivatePushToken(r.Context(), tenantContext, request); err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) CreateAPIKey(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request CreateAPIKeyRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}

	result, err := handler.repo.CreateAPIKey(r.Context(), tenantContext, CreateAPIKeyInput{
		Name:   strings.TrimSpace(request.Name),
		Scopes: request.Scopes,
	})
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusCreated, Envelope[CreateAPIKeyResult]{Data: result})
}

func (handler Handler) SetAPIKeyDestination(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request APIKeyDestination
	if err := httpserver.DecodeJSON(w, r, &request, 1<<16); err != nil {
		return
	}

	item, err := handler.repo.SetAPIKeyDestination(r.Context(), tenantContext, r.PathValue("id"), request)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[APIKey]{Data: item})
}

func (handler Handler) DeleteAPIKey(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	if err := handler.repo.DeleteAPIKey(r.Context(), tenantContext, r.PathValue("id")); err != nil {
		writeSettingsError(w, r, err)
		return
	}

	w.WriteHeader(http.StatusNoContent)
}

func (handler Handler) ShowSubscription(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	overview, err := handler.repo.GetSubscriptionOverview(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[SubscriptionOverview]{Data: overview})
}

func (handler Handler) RefreshSubscriptionPayment(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	payment, err := handler.repo.RefreshSubscriptionPayment(
		r.Context(),
		tenantContext,
		r.PathValue("id"),
	)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	w.Header().Set("Cache-Control", "no-store")
	httpserver.WriteJSON(w, http.StatusOK, Envelope[PaymentHistoryItem]{Data: payment})
}

func (handler Handler) UpdateSubscriptionBilling(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request UpdateBillingRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}

	overview, err := handler.repo.UpdateSubscriptionBilling(r.Context(), tenantContext, request)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[SubscriptionOverview]{Data: overview})
}

func (handler Handler) SelectSubscriptionPlan(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	defer r.Body.Close()
	var request SelectSubscriptionPlanRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}

	overview, err := handler.repo.SelectSubscriptionPlan(r.Context(), tenantContext, request.PlanID)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, Envelope[SubscriptionOverview]{Data: overview})
}

func (handler Handler) ListOrganizationRoles(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	items, err := handler.repo.ListOrganizationRoles(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]map[string]any]{Data: items})
}

func (handler Handler) ListAvailablePermissions(w http.ResponseWriter, r *http.Request) {
	items, err := handler.repo.ListAvailablePermissions(r.Context())
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]map[string]any]{Data: items})
}

func (handler Handler) ShowUserPermissions(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	profile, err := handler.repo.GetUserPermissions(r.Context(), tenantContext, r.PathValue("id"))
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[UserPermissionProfile]{Data: profile})
}

func (handler Handler) ReplaceUserPermissions(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	defer r.Body.Close()
	var request ReplaceUserPermissionsRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	profile, err := handler.repo.ReplaceUserPermissions(r.Context(), tenantContext, r.PathValue("id"), request.Permissions)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	handler.publishUserPermissionsChanged(tenantContext, r.PathValue("id"))
	httpserver.WriteJSON(w, http.StatusOK, Envelope[UserPermissionProfile]{Data: profile})
}

func (handler Handler) publishUserPermissionsChanged(tenantContext tenant.Context, userID string) {
	handler.publisher.Publish(realtime.NewTargetedEvent(
		"access.permissions.changed",
		tenantContext.OrganizationID,
		userID,
		map[string]any{"targetUserId": userID},
	))
}

func (handler Handler) ResetUserPermissions(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	profile, err := handler.repo.ResetUserPermissions(r.Context(), tenantContext, r.PathValue("id"))
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	handler.publishUserPermissionsChanged(tenantContext, r.PathValue("id"))
	httpserver.WriteJSON(w, http.StatusOK, Envelope[UserPermissionProfile]{Data: profile})
}

func (handler Handler) ListRolePermissions(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	items, err := handler.repo.ListRolePermissions(r.Context(), tenantContext, r.PathValue("id"))
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]map[string]any]{Data: items})
}

func (handler Handler) ListUserOrganizationRoles(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	items, err := handler.repo.ListUserOrganizationRoles(r.Context(), tenantContext)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]map[string]any]{Data: items})
}

func (handler Handler) CreateRole(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	defer r.Body.Close()
	payload := map[string]any{}
	if err := httpserver.DecodeJSON(w, r, &payload, 1<<20); err != nil {
		return
	}
	item, err := handler.repo.CreateRole(r.Context(), tenantContext, payload)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	handler.publishRoleAccessChanged(tenantContext, fmt.Sprint(item["id"]))
	httpserver.WriteJSON(w, http.StatusCreated, Envelope[map[string]any]{Data: item})
}

func (handler Handler) UpdateRole(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	defer r.Body.Close()
	payload := map[string]any{}
	if err := httpserver.DecodeJSON(w, r, &payload, 1<<20); err != nil {
		return
	}
	item, err := handler.repo.UpdateRole(r.Context(), tenantContext, r.PathValue("id"), payload)
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	handler.publishRoleAccessChanged(tenantContext, r.PathValue("id"))
	httpserver.WriteJSON(w, http.StatusOK, Envelope[map[string]any]{Data: item})
}

func (handler Handler) DeleteRole(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	if err := handler.repo.DeleteRole(r.Context(), tenantContext, r.PathValue("id")); err != nil {
		writeSettingsError(w, r, err)
		return
	}
	handler.publishRoleAccessChanged(tenantContext, r.PathValue("id"))
	w.WriteHeader(http.StatusNoContent)
}

func (handler Handler) ReplaceRolePermissions(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	defer r.Body.Close()
	payload := struct {
		Permissions []string `json:"permissions"`
	}{}
	if err := httpserver.DecodeJSON(w, r, &payload, 1<<20); err != nil {
		return
	}
	if err := handler.repo.ReplaceRolePermissions(r.Context(), tenantContext, r.PathValue("id"), payload.Permissions); err != nil {
		writeSettingsError(w, r, err)
		return
	}
	handler.publishRoleAccessChanged(tenantContext, r.PathValue("id"))
	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) AssignUserRole(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	defer r.Body.Close()
	payload := struct {
		UserID string  `json:"userId"`
		RoleID *string `json:"roleId"`
	}{}
	if err := httpserver.DecodeJSON(w, r, &payload, 1<<20); err != nil {
		return
	}
	roleID := ""
	if payload.RoleID != nil {
		roleID = *payload.RoleID
	}
	if err := handler.repo.AssignUserRole(r.Context(), tenantContext, payload.UserID, roleID); err != nil {
		writeSettingsError(w, r, err)
		return
	}
	handler.publishRoleAccessChanged(tenantContext, roleID)
	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) publishRoleAccessChanged(tenantContext tenant.Context, roleID string) {
	// One organization-wide event also reaches assignments that were revoked by
	// this change. The server recalculates authorization on the next request.
	handler.publisher.Publish(realtime.NewEvent(
		"access.roles.changed",
		tenantContext.OrganizationID,
		"",
		map[string]any{"roleId": roleID},
	))
}

func (handler Handler) HasPermission(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.UserID == "" {
		httpserver.WriteError(w, r, http.StatusUnauthorized, "unauthorized", "Missing authenticated user.")
		return
	}
	allowed, err := handler.repo.HasPermission(r.Context(), tenantContext, r.URL.Query().Get("permissionKey"))
	if err != nil {
		writeSettingsError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[bool]{Data: allowed})
}

func parseImageUpload(w http.ResponseWriter, r *http.Request) (string, int64, io.Reader, func(), error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxSettingsImageUploadBytes+(1<<20))
	if err := r.ParseMultipartForm(maxSettingsImageUploadBytes + (1 << 20)); err != nil {
		return "", 0, nil, nil, fmt.Errorf("%w: invalid multipart form", ErrInvalidInput)
	}
	cleanup := func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}

	file, fileHeader, err := r.FormFile("file")
	if err != nil {
		cleanup()
		return "", 0, nil, nil, fmt.Errorf("%w: file is required", ErrInvalidInput)
	}

	if fileHeader.Size <= 0 {
		file.Close()
		cleanup()
		return "", 0, nil, nil, fmt.Errorf("%w: file is empty", ErrInvalidInput)
	}
	if fileHeader.Size > maxSettingsImageUploadBytes {
		file.Close()
		cleanup()
		return "", 0, nil, nil, fmt.Errorf("%w: file exceeds 10MB", ErrInvalidInput)
	}

	buffer := make([]byte, 512)
	readBytes, err := file.Read(buffer)
	if err != nil && !errors.Is(err, io.EOF) {
		file.Close()
		cleanup()
		return "", 0, nil, nil, fmt.Errorf("%w: could not read file", ErrInvalidInput)
	}
	buffer = buffer[:readBytes]

	contentType, err := normalizeImageContentType(http.DetectContentType(buffer), fileHeader.Header.Get("Content-Type"))
	if err != nil {
		file.Close()
		cleanup()
		return "", 0, nil, nil, err
	}

	return contentType, fileHeader.Size, io.MultiReader(bytes.NewReader(buffer), file), func() {
		file.Close()
		cleanup()
	}, nil
}

func normalizeImageContentType(detected string, declared string) (string, error) {
	detected = cleanContentType(detected)
	declared = cleanContentType(declared)

	if isAllowedImageContentType(detected) {
		return detected, nil
	}
	if isAllowedImageContentType(declared) {
		return declared, nil
	}

	return "", ErrInvalidInput
}

func cleanContentType(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if before, _, ok := strings.Cut(value, ";"); ok {
		return strings.TrimSpace(before)
	}

	return value
}

func isAllowedImageContentType(value string) bool {
	switch value {
	case "image/jpeg", "image/png", "image/webp", "image/gif":
		return true
	default:
		return false
	}
}

func writeSettingsError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrPropertySettingsConflict):
		httpserver.WriteError(w, r, http.StatusConflict, "property_settings_conflict", "As configurações de imóveis foram alteradas em outra sessão. Recarregue os dados e revise suas escolhas antes de tentar novamente.")
	case errors.Is(err, ErrPushVAPIDMismatch):
		httpserver.WriteError(w, r, http.StatusConflict, "push_vapid_key_mismatch", "Push configuration changed. Refresh the app and enable notifications again.")
	case errors.Is(err, ErrCheckoutInProgress):
		httpserver.WriteError(w, r, http.StatusConflict, "billing_checkout_in_progress", "Finish or cancel the current checkout before selecting another plan.")
	case errors.Is(err, ErrPlanChangeInProgress):
		httpserver.WriteError(w, r, http.StatusConflict, "billing_plan_change_in_progress", "A different plan change is already scheduled for this subscription.")
	case errors.Is(err, ErrPlanChangeRequiresActive):
		httpserver.WriteError(w, r, http.StatusConflict, "billing_plan_change_requires_active", "Regularize the current subscription before changing plans.")
	case errors.Is(err, ErrAsaasNotConfigured):
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "asaas_plan_change_unavailable", "Automatic plan changes are temporarily unavailable.")
	case errors.Is(err, ErrAsaasAmbiguous):
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "asaas_plan_change_reconciling", "The plan change is being reconciled with the billing provider. Try again shortly.")
	case errors.Is(err, ErrAsaasOperation):
		httpserver.WriteError(w, r, http.StatusBadGateway, "asaas_plan_change_failed", "The billing provider rejected the plan change.")
	case errors.Is(err, ErrPaymentNotFound):
		httpserver.WriteError(w, r, http.StatusNotFound, "billing_payment_not_found", "Payment was not found.")
	case errors.Is(err, ErrPaymentProviderMismatch):
		httpserver.WriteError(w, r, http.StatusBadGateway, "billing_payment_identity_mismatch", "The payment could not be safely reconciled.")
	case errors.Is(err, ErrInvalidInput):
		httpserver.WriteError(w, r, http.StatusBadRequest, "invalid_settings_input", "Settings input is invalid.")
	case errors.Is(err, ErrAPIKeyDestinationUnavailable):
		httpserver.WriteError(w, r, http.StatusConflict, "api_key_destination_not_ready", "O destino por chave ainda não está disponível: falta aplicar a atualização do banco.")
	case errors.Is(err, ErrAPIKeyScopesUnavailable):
		httpserver.WriteError(w, r, http.StatusConflict, "api_key_scopes_not_ready", "API key permissions need the latest database migration.")
	case errors.Is(err, ErrAPIKeyNotFound):
		httpserver.WriteError(w, r, http.StatusNotFound, "api_key_not_found", "API key was not found.")
	case errors.Is(err, ErrStorageNotConfigured):
		httpserver.WriteError(w, r, http.StatusInternalServerError, "settings_storage_not_configured", "Settings storage is not configured.")
	case errors.Is(err, ErrStorageOperation):
		httpserver.WriteError(w, r, http.StatusBadGateway, "settings_storage_failed", "Settings storage operation failed.")
	case errors.Is(err, ErrCurrentPasswordRequired):
		httpserver.WriteError(w, r, http.StatusBadRequest, "current_password_required", "Informe a senha atual.")
	case errors.Is(err, ErrCurrentPasswordInvalid):
		httpserver.WriteError(w, r, http.StatusForbidden, "current_password_invalid", "Não foi possível confirmar a senha atual. Confira a senha ou solicite um link de recuperação.")
	case errors.Is(err, ErrCurrentPasswordRateLimited):
		httpserver.WriteError(w, r, http.StatusTooManyRequests, "current_password_rate_limited", "Muitas tentativas de confirmação. Aguarde alguns minutos e tente novamente.")
	case errors.Is(err, ErrPasswordSessionRevocationUnconfirmed):
		httpserver.WriteError(w, r, http.StatusBadGateway, "password_session_revocation_unconfirmed", "A senha não foi atualizada porque não foi possível confirmar o encerramento das sessões. Tente novamente.")
	case errors.Is(err, ErrPasswordUpdateAfterRevocationUnconfirmed):
		httpserver.WriteError(w, r, http.StatusBadGateway, "password_update_unconfirmed_after_revocation", "A revogação das sessões foi aceita, mas não foi possível confirmar a atualização da senha. Solicite um novo link de recuperação se necessário.")
	case errors.Is(err, ErrAuthNotConfigured):
		httpserver.WriteError(w, r, http.StatusInternalServerError, "settings_auth_not_configured", "Settings auth admin is not configured.")
	case errors.Is(err, ErrAuthOperation):
		httpserver.WriteError(w, r, http.StatusBadGateway, "settings_auth_failed", "Settings auth operation failed.")
	case errors.Is(err, ErrPermissionStorage):
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "permission_storage_unavailable", "User permission storage has not been enabled yet.")
	case errors.Is(err, tenant.ErrOrganizationAccessDenied):
		httpserver.WriteError(w, r, http.StatusForbidden, "permission_denied", "You do not have permission to perform this action.")
	default:
		slog.Error("settings operation failed",
			"error", err,
			"request_id", httpserver.RequestIDFromContext(r.Context()),
			"path", r.URL.Path,
			"method", r.Method,
		)
		httpserver.WriteError(w, r, http.StatusInternalServerError, "settings_operation_failed", "Unable to complete settings operation.")
	}
}
