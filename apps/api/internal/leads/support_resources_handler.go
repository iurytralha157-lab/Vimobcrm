package leads

import (
	"net/http"
	"strconv"
	"strings"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/realtime"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func (handler Handler) ListContacts(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	requestedMode := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("mode")))
	export := requestedMode == "export" || requestedMode == "full"
	if export && !tenantContext.HasPermission(permissions.LeadExport) {
		httpserver.WriteError(w, r, http.StatusForbidden, "permission_denied", "You do not have permission to export leads.")
		return
	}
	startedAt := time.Now()
	if export {
		httpserver.LogOperation(r, "contact_export", "request_started", startedAt, nil)
	}

	filter, err := ParseContactListFilter(r.URL.Query())
	if err != nil {
		logContactExport(r, export, startedAt, "invalid_request", err)
		writeLeadError(w, r, err)
		return
	}
	if filter.ResponseMode == "page" {
		page, err := handler.repo.ListContactsPage(r.Context(), tenantContext, filter)
		if err != nil {
			logContactExport(r, export, startedAt, "page_read_failed", err)
			writeLeadError(w, r, err)
			return
		}
		err = httpserver.WriteJSON(w, http.StatusOK, page)
		logContactExport(r, export, startedAt, "response", err)
		return
	}

	contacts, err := handler.repo.ListContacts(r.Context(), tenantContext, filter)
	if err != nil {
		logContactExport(r, export, startedAt, "list_read_failed", err)
		writeLeadError(w, r, err)
		return
	}

	err = httpserver.WriteJSON(w, http.StatusOK, map[string][]Contact{"data": contacts})
	logContactExport(r, export, startedAt, "response", err)
}

func logContactExport(r *http.Request, export bool, startedAt time.Time, phase string, err error) {
	if !export {
		return
	}
	if ctxErr := r.Context().Err(); ctxErr != nil {
		httpserver.LogOperation(r, "contact_export", "cancelled", startedAt, ctxErr)
		return
	}
	if phase == "response" && err != nil {
		phase = "response_write_failed"
	}
	if phase == "response" && err == nil {
		phase = "response_written"
	}
	httpserver.LogOperation(r, "contact_export", phase, startedAt, err)
}

func (handler Handler) ListTags(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	if r.URL.Query().Get("view") == "catalog" {
		tags, err := handler.repo.ListTagCatalog(r.Context(), tenantContext)
		if err != nil {
			writeLeadError(w, r, err)
			return
		}
		httpserver.WriteJSON(w, http.StatusOK, map[string][]TagCatalog{"data": tags})
		return
	}

	tags, err := handler.repo.ListTags(r.Context(), tenantContext)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, map[string][]Tag{"data": tags})
}

func (handler Handler) CreateTag(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[TagMutationRequest](w, r, 1<<16)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	tag, err := handler.repo.CreateTag(r.Context(), tenantContext, input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	handler.publisher.Publish(realtime.NewEvent("tag.created", tenantContext.OrganizationID, tenantContext.UserID, map[string]any{"tagId": tag.ID}))
	httpserver.WriteJSON(w, http.StatusCreated, map[string]Tag{"data": tag})
}

func (handler Handler) UpdateTag(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[TagMutationRequest](w, r, 1<<16)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	tag, err := handler.repo.UpdateTag(r.Context(), tenantContext, r.PathValue("id"), input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	handler.publisher.Publish(realtime.NewEvent("tag.updated", tenantContext.OrganizationID, tenantContext.UserID, map[string]any{"tagId": tag.ID}))
	httpserver.WriteJSON(w, http.StatusOK, map[string]Tag{"data": tag})
}

func (handler Handler) DeleteTag(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	revision, err := parseTagRevision(r.Header.Get("If-Match"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	if err := handler.repo.DeleteTag(r.Context(), tenantContext, r.PathValue("id"), revision); err != nil {
		writeLeadError(w, r, err)
		return
	}
	tagID, _ := normalizeUUID(r.PathValue("id"))
	handler.publisher.Publish(realtime.NewEvent("tag.deleted", tenantContext.OrganizationID, tenantContext.UserID, map[string]any{"tagId": tagID}))
	w.WriteHeader(http.StatusNoContent)
}

func (handler Handler) TagUsage(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	usage, err := handler.repo.TagUsage(r.Context(), tenantContext, r.PathValue("id"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]TagUsage{"data": usage})
}

func (handler Handler) ListLeadSources(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	sources, err := handler.repo.ListLeadSources(r.Context(), tenantContext)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, map[string][]LeadSource{"data": sources})
}

func (handler Handler) CreateLeadSource(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[LeadSourceMutationRequest](w, r, 1<<16)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	source, err := handler.repo.CreateLeadSource(r.Context(), tenantContext, input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, map[string]LeadSource{"data": source})
}

func (handler Handler) ListActivities(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	activities, err := handler.repo.ListActivities(r.Context(), tenantContext, r.URL.Query().Get("leadId"), limit)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string][]Activity{"data": activities})
}

func (handler Handler) CreateActivity(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[ActivityCreateRequest](w, r, 1<<18)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	activity, err := handler.repo.CreateActivity(r.Context(), tenantContext, input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, map[string]Activity{"data": activity})
}

func (handler Handler) ShowLeadMeta(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	meta, err := handler.repo.GetLeadMeta(r.Context(), tenantContext, r.URL.Query().Get("leadId"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]*LeadMeta{"data": meta})
}

func (handler Handler) ListLeadAttachments(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	filter, err := ParseLeadAttachmentListFilter(r.URL.Query())
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	attachments, err := handler.repo.ListLeadAttachmentsWithOptions(r.Context(), tenantContext, filter)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string][]LeadAttachment{"data": attachments})
}

func (handler Handler) ShowLeadAttachmentAccess(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	attachment, err := handler.repo.GetLeadAttachmentAccess(r.Context(), tenantContext, r.PathValue("id"), r.PathValue("attachmentId"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	w.Header().Set("Cache-Control", "private, no-store")
	httpserver.WriteJSON(w, http.StatusOK, map[string]LeadAttachment{"data": attachment})
}

func (handler Handler) CreateLeadAttachment(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[LeadAttachmentCreateRequest](w, r, 1<<20)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	attachment, err := handler.repo.CreateLeadAttachment(r.Context(), tenantContext, input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, map[string]LeadAttachment{"data": attachment})
}

func (handler Handler) ListLeadTasks(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	tasks, err := handler.repo.ListLeadTasks(r.Context(), tenantContext, r.URL.Query().Get("leadId"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string][]LeadTask{"data": tasks})
}

func (handler Handler) CreateLeadTask(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[LeadTaskCreateRequest](w, r, 1<<18)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	task, err := handler.repo.CreateLeadTask(r.Context(), tenantContext, input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, map[string]LeadTask{"data": task})
}

func (handler Handler) PatchLeadTask(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[LeadTaskPatchRequest](w, r, 1<<18)
	if !ok {
		return
	}
	task, err := handler.repo.PatchLeadTask(r.Context(), tenantContext, r.PathValue("id"), request)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]LeadTask{"data": task})
}

func (handler Handler) CompleteCadenceTask(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	request, ok := httpserver.DecodeJSONValue[CompleteCadenceTaskRequest](w, r, 1<<18)
	if !ok {
		return
	}
	input, err := request.Validate()
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	task, err := handler.repo.CompleteCadenceTask(r.Context(), tenantContext, input)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]LeadTask{"data": task})
}

func (handler Handler) ListNotifications(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	if limit == 0 {
		limit = 50
	}
	cursor, err := decodeNotificationCursor(r.URL.Query().Get("cursor"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	filter, err := parseNotificationListFilters(r.URL.Query())
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	notifications, nextCursor, err := handler.repo.ListNotificationsFiltered(r.Context(), tenantContext, r.URL.Query().Get("userId"), cursor, limit, filter)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	var encodedNextCursor *string
	if nextCursor != nil {
		value := encodeNotificationCursor(*nextCursor)
		encodedNextCursor = &value
	}
	httpserver.WriteJSON(w, http.StatusOK, NotificationListResponse{
		Data:       notifications,
		NextCursor: encodedNextCursor,
	})
}

func (handler Handler) CountUnreadNotifications(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	count, err := handler.repo.CountUnreadNotifications(r.Context(), tenantContext, r.URL.Query().Get("userId"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]int64{"count": count})
}

func (handler Handler) MarkNotificationRead(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	if err := handler.repo.MarkNotificationRead(r.Context(), tenantContext, r.PathValue("id")); err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) MarkAllNotificationsRead(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	if err := handler.repo.MarkAllNotificationsRead(r.Context(), tenantContext); err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) CreateNotification(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	request, ok := httpserver.DecodeJSONValue[CreateNotificationRequest](w, r, 1<<18)
	if !ok {
		return
	}
	notification, err := handler.repo.CreateNotification(r.Context(), tenantContext, request)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	handler.publishNotificationEvent(tenantContext, "notification.created", notification)
	httpserver.WriteJSON(w, http.StatusCreated, map[string]Notification{"data": notification})
}

func (handler Handler) DispatchNotification(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}
	request, ok := httpserver.DecodeJSONValue[DispatchNotificationRequest](w, r, 1<<18)
	if !ok {
		return
	}
	result, err := handler.repo.DispatchNotification(r.Context(), tenantContext, request)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	if result.Notification != nil {
		handler.publishNotificationEvent(tenantContext, "notification.created", *result.Notification)
	}
	status := http.StatusOK
	if result.Notification != nil && result.Notification.CreatedAt.After(time.Now().Add(-5*time.Second)) {
		status = http.StatusCreated
	}
	httpserver.WriteJSON(w, status, result)
}

func (handler Handler) publishNotificationEvent(tenantContext tenant.Context, eventType string, notification Notification) {
	handler.publisher.Publish(realtime.NewEvent(eventType, tenantContext.OrganizationID, tenantContext.UserID, map[string]any{
		"notificationId": notification.ID,
		"userId":         notification.UserID,
		"type":           notification.Type,
		"leadId":         notification.LeadID,
	}))
}

func (handler Handler) ShowLeadVisibility(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.FromContext(r.Context())
	if !ok || tenantContext.OrganizationID == "" {
		httpserver.WriteError(w, r, http.StatusForbidden, "organization_required", "Organization context is required.")
		return
	}

	visibility, err := handler.repo.GetLeadVisibility(r.Context(), tenantContext)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]LeadVisibility{"data": visibility})
}
