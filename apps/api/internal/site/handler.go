package site

import (
	"bytes"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"strconv"
	"strings"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/distribution"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/publicingress"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/realtime"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type Handler struct {
	repo                   Repository
	publisher              realtime.Publisher
	publicClientIPResolver publicingress.ClientIPResolver
}

const (
	maxSiteAssetBytes   = 10 << 20
	maxSiteFaviconBytes = 1 << 20
)

func NewHandler(repo Repository, publishers ...realtime.Publisher) Handler {
	publisher := realtime.Publisher(realtime.NoopPublisher{})
	if len(publishers) > 0 && publishers[0] != nil {
		publisher = publishers[0]
	}
	return Handler{repo: repo, publisher: publisher}
}

func (handler Handler) WithPublicClientIPResolver(
	resolver publicingress.ClientIPResolver,
) Handler {
	handler.publicClientIPResolver = resolver
	return handler
}

func (handler Handler) ShowSite(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	site, err := handler.repo.GetSite(r.Context(), tenantContext)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[*OrganizationSite]{Data: site})
}

func (handler Handler) CreateSite(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	payload, ok := httpserver.DecodeJSONMap(w, r, 2<<20)
	if !ok {
		return
	}
	site, err := handler.repo.CreateSite(r.Context(), tenantContext, payload)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, Envelope[OrganizationSite]{Data: site})
}

func (handler Handler) UpdateSite(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	payload, ok := httpserver.DecodeJSONMap(w, r, 2<<20)
	if !ok {
		return
	}
	site, err := handler.repo.UpdateSite(r.Context(), tenantContext, payload)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[OrganizationSite]{Data: site})
}

func (handler Handler) UploadAsset(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}

	assetType, contentType, size, body, cleanup, err := parseAssetUpload(w, r)
	if cleanup != nil {
		defer cleanup()
	}
	if err != nil {
		writeSiteError(w, r, err)
		return
	}

	uploaded, err := handler.repo.UploadAsset(r.Context(), tenantContext, assetType, contentType, size, body)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, Envelope[AssetUpload]{Data: uploaded})
}

func (handler Handler) ListMenuItems(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	items, err := handler.repo.ListMenuItems(r.Context(), tenantContext)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]SiteMenuItem]{Data: items})
}

func (handler Handler) CreateMenuItem(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request MenuItemRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	item, err := handler.repo.CreateMenuItem(r.Context(), tenantContext, request)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, Envelope[SiteMenuItem]{Data: item})
}

func (handler Handler) UpdateMenuItem(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request MenuItemRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	item, err := handler.repo.UpdateMenuItem(r.Context(), tenantContext, r.PathValue("id"), request)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[SiteMenuItem]{Data: item})
}

func (handler Handler) DeleteMenuItem(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	if err := handler.repo.DeleteMenuItem(r.Context(), tenantContext, r.PathValue("id")); err != nil {
		writeSiteError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (handler Handler) ReorderMenuItems(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request ReorderRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	if err := handler.repo.ReorderMenuItems(r.Context(), tenantContext, request.Items); err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) ListSearchFilters(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	items, err := handler.repo.ListSearchFilters(r.Context(), tenantContext)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]SiteSearchFilter]{Data: items})
}

func (handler Handler) CreateSearchFilter(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request SearchFilterRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	item, err := handler.repo.CreateSearchFilter(r.Context(), tenantContext, request)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusCreated, Envelope[SiteSearchFilter]{Data: item})
}

func (handler Handler) UpdateSearchFilter(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request SearchFilterRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	item, err := handler.repo.UpdateSearchFilter(r.Context(), tenantContext, r.PathValue("id"), request)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[SiteSearchFilter]{Data: item})
}

func (handler Handler) DeleteSearchFilter(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	if err := handler.repo.DeleteSearchFilter(r.Context(), tenantContext, r.PathValue("id")); err != nil {
		writeSiteError(w, r, err)
		return
	}
	w.WriteHeader(http.StatusNoContent)
}

func (handler Handler) ReorderSearchFilters(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request ReorderRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	if err := handler.repo.ReorderSearchFilters(r.Context(), tenantContext, request.Items); err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]bool{"ok": true})
}

func (handler Handler) ResolvePublicSite(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Cache-Control", "no-store")
	domain := strings.TrimSpace(r.URL.Query().Get("domain"))
	if domain == "" {
		domain = strings.TrimSpace(r.Host)
	}

	siteConfig, err := handler.repo.ResolvePublicSite(r.Context(), domain)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	if siteConfig == nil {
		httpserver.WriteJSON(w, http.StatusOK, map[string]any{"found": false})
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, map[string]any{
		"found":       true,
		"site_config": siteConfig,
	})
}

func (handler Handler) PublicSiteData(w http.ResponseWriter, r *http.Request) {
	payload, err := handler.repo.PublicSiteData(
		r.Context(),
		r.URL.Query().Get("organization_id"),
		r.URL.Query().Get("endpoint"),
		r.URL.Query(),
	)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}

	httpserver.WriteJSON(w, http.StatusOK, payload)
}

func (handler Handler) ListPublicMenuItems(w http.ResponseWriter, r *http.Request) {
	query := r.URL.Query()
	items, err := handler.repo.ListPublicMenuItems(r.Context(), query.Get("organization_id"), query.Get("include_inactive") == "true")
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]SiteMenuItem]{Data: items})
}

func (handler Handler) ListPublicSearchFilters(w http.ResponseWriter, r *http.Request) {
	items, err := handler.repo.ListPublicSearchFilters(r.Context(), r.URL.Query().Get("organization_id"))
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, Envelope[[]SiteSearchFilter]{Data: items})
}

func (handler Handler) SubmitPublicContact(w http.ResponseWriter, r *http.Request) {
	var request PublicContactRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	request.ClientIP = handler.publicClientIPResolver.Resolve(r)
	result, err := handler.repo.CreatePublicContact(r.Context(), request)
	if err != nil {
		writeSiteError(w, r, err)
		return
	}
	leadID, _ := result["lead_id"].(string)
	idempotent, _ := result["idempotent"].(bool)
	filtered, _ := result["filtered"].(bool)
	if leadID != "" && !idempotent && !filtered {
		eventType := "lead.created"
		if reentry, _ := result["reentry"].(bool); reentry {
			eventType = "lead.reentered"
		}
		handler.publishSiteEvent(eventType, request.OrganizationID, map[string]any{
			"leadId": leadID,
			"source": "site",
		})
	}
	status := http.StatusCreated
	if idempotent || filtered {
		status = http.StatusOK
	}
	httpserver.WriteJSON(w, status, result)
}

func (handler Handler) TrackPublicEvent(w http.ResponseWriter, r *http.Request) {
	var request PublicTrackingRequest
	if err := httpserver.DecodeJSON(w, r, &request, 1<<20); err != nil {
		return
	}
	if !validatePublicTrackingRequest(request, false) {
		writeSiteError(w, r, ErrInvalidInput)
		return
	}
	request.ClientIP = handler.publicClientIPResolver.Resolve(r)
	request.Metadata = sanitizePublicTrackingClientMetadata(request.EventType, request.Metadata)
	if handler.publicClientIPResolver.TrustsForwardedHeaders(r) {
		enrichTrackingLocation(&request, r.Header)
	} else {
		// Browser timezone may still provide a coarse country fallback, but
		// client-forgeable infrastructure headers are ignored.
		enrichTrackingLocation(&request, nil)
	}
	if err := handler.repo.CreatePublicTrackingEvent(r.Context(), request); err != nil {
		writeSiteError(w, r, err)
		return
	}
	// Site analytics already refresh on bounded per-view polling. Broadcasting every
	// pageview/click would fan out private visitor identifiers and trigger a
	// dashboard refetch storm under normal public traffic.
	httpserver.WriteJSON(w, http.StatusCreated, map[string]bool{"ok": true})
}

func enrichTrackingLocation(request *PublicTrackingRequest, header http.Header) {
	latitude, latOK := trackingCoordinate(header, "X-Vercel-IP-Latitude", "CF-IPLatitude")
	longitude, lngOK := trackingCoordinate(header, "X-Vercel-IP-Longitude", "CF-IPLongitude")
	city := trackingHeaderValue(header, "X-Vercel-IP-City", "CF-IPCity")
	region := trackingHeaderValue(header, "X-Vercel-IP-Country-Region", "CF-Region", "CF-Region-Code")
	country := trackingHeaderValue(header, "X-Vercel-IP-Country", "CF-IPCountry")
	if country == "" {
		country = trackingCountryFromMetadata(request.Metadata)
	}
	hasCoordinates := latOK && lngOK && latitude >= -90 && latitude <= 90 && longitude >= -180 && longitude <= 180
	if !hasCoordinates && city == "" && region == "" && country == "" {
		return
	}
	if request.Metadata == nil {
		request.Metadata = map[string]any{}
	}
	if hasCoordinates {
		request.Metadata["lat"] = latitude
		request.Metadata["lng"] = longitude
	}
	if city != "" {
		if decoded, err := url.QueryUnescape(city); err == nil {
			city = decoded
		}
		request.Metadata["city"] = cleanTrackingLocationText(city)
	}
	if region != "" {
		request.Metadata["region"] = cleanTrackingLocationText(region)
	}
	if country != "" {
		request.Metadata["country"] = cleanTrackingLocationText(country)
	}
	request.LocationEnriched = true
}

func trackingCountryFromMetadata(metadata map[string]any) string {
	if metadata == nil {
		return ""
	}

	timezone, _ := metadata["timezone"].(string)
	timezone = strings.TrimSpace(timezone)
	timezoneCountries := map[string]string{
		"America/Araguaina":              "BR",
		"America/Bahia":                  "BR",
		"America/Belem":                  "BR",
		"America/Boa_Vista":              "BR",
		"America/Campo_Grande":           "BR",
		"America/Cuiaba":                 "BR",
		"America/Eirunepe":               "BR",
		"America/Fortaleza":              "BR",
		"America/Maceio":                 "BR",
		"America/Manaus":                 "BR",
		"America/Noronha":                "BR",
		"America/Porto_Velho":            "BR",
		"America/Recife":                 "BR",
		"America/Rio_Branco":             "BR",
		"America/Santarem":               "BR",
		"America/Sao_Paulo":              "BR",
		"Atlantic/Azores":                "PT",
		"Atlantic/Madeira":               "PT",
		"Europe/Lisbon":                  "PT",
		"America/Argentina/Buenos_Aires": "AR",
		"America/Montevideo":             "UY",
		"America/Asuncion":               "PY",
		"America/La_Paz":                 "BO",
		"America/Lima":                   "PE",
		"America/Santiago":               "CL",
	}
	if country := timezoneCountries[timezone]; country != "" {
		return country
	}

	locale, _ := metadata["locale"].(string)
	parts := strings.FieldsFunc(strings.TrimSpace(locale), func(r rune) bool { return r == '-' || r == '_' })
	for index := len(parts) - 1; index >= 0; index-- {
		candidate := strings.ToUpper(parts[index])
		if len(candidate) == 2 && candidate[0] >= 'A' && candidate[0] <= 'Z' && candidate[1] >= 'A' && candidate[1] <= 'Z' {
			return candidate
		}
	}
	return ""
}

func trackingCoordinate(header http.Header, names ...string) (float64, bool) {
	value := trackingHeaderValue(header, names...)
	if value == "" {
		return 0, false
	}
	coordinate, err := strconv.ParseFloat(value, 64)
	return coordinate, err == nil
}

func trackingHeaderValue(header http.Header, names ...string) string {
	for _, name := range names {
		if value := strings.TrimSpace(header.Get(name)); value != "" {
			return value
		}
	}
	return ""
}

func cleanTrackingLocationText(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	runes := []rune(value)
	if len(runes) > 120 {
		return string(runes[:120])
	}
	return value
}

func (handler Handler) publishSiteEvent(eventType string, organizationID string, data map[string]any) {
	organizationID = strings.TrimSpace(organizationID)
	if organizationID == "" {
		return
	}
	handler.publisher.Publish(realtime.NewEvent(eventType, organizationID, "", data))
}

func optionalStringValue(value *string) string {
	if value == nil {
		return ""
	}
	return strings.TrimSpace(*value)
}

func parseAssetUpload(w http.ResponseWriter, r *http.Request) (string, string, int64, io.Reader, func(), error) {
	r.Body = http.MaxBytesReader(w, r.Body, maxSiteAssetBytes+(1<<20))
	if err := r.ParseMultipartForm(maxSiteAssetBytes + (1 << 20)); err != nil {
		return "", "", 0, nil, nil, fmt.Errorf("%w: invalid multipart form", ErrInvalidInput)
	}
	cleanup := func() {
		if r.MultipartForm != nil {
			_ = r.MultipartForm.RemoveAll()
		}
	}

	assetType := strings.TrimSpace(r.FormValue("type"))
	if !isAllowedAssetType(assetType) {
		cleanup()
		return "", "", 0, nil, nil, ErrInvalidInput
	}
	file, fileHeader, err := r.FormFile("file")
	if err != nil {
		cleanup()
		return "", "", 0, nil, nil, fmt.Errorf("%w: file is required", ErrInvalidInput)
	}
	closeUpload := func() {
		_ = file.Close()
		cleanup()
	}
	if !validSiteAssetSize(assetType, fileHeader.Size) {
		closeUpload()
		return "", "", 0, nil, nil, fmt.Errorf("%w: invalid file size", ErrInvalidInput)
	}

	buffer := make([]byte, min(512, fileHeader.Size))
	if _, err := io.ReadFull(file, buffer); err != nil {
		closeUpload()
		return "", "", 0, nil, nil, fmt.Errorf("%w: could not read file", ErrInvalidInput)
	}

	contentType, err := normalizeAssetContentType(assetType, buffer, fileHeader.Header.Get("Content-Type"))
	if err != nil {
		closeUpload()
		return "", "", 0, nil, nil, err
	}

	return assetType, contentType, fileHeader.Size, io.MultiReader(bytes.NewReader(buffer), file), closeUpload, nil
}

func validSiteAssetSize(assetType string, size int64) bool {
	return size > 0 && size <= maxSiteAssetBytes && (assetType != "favicon" || size <= maxSiteFaviconBytes)
}

func normalizeAssetContentType(assetType string, prefix []byte, declared string) (string, error) {
	detected := cleanContentType(http.DetectContentType(prefix))
	if detected == "image/x-icon" && (len(prefix) < 6 || prefix[2] != 1 || prefix[4] == 0 && prefix[5] == 0) {
		return "", ErrInvalidInput
	}
	if !isAllowedAssetContentType(assetType, detected) {
		return "", ErrInvalidInput
	}

	declared = cleanContentType(declared)
	if declared != "" && declared != "application/octet-stream" && declared != detected {
		return "", ErrInvalidInput
	}
	return detected, nil
}

func cleanContentType(value string) string {
	value = strings.ToLower(strings.TrimSpace(value))
	if before, _, ok := strings.Cut(value, ";"); ok {
		value = strings.TrimSpace(before)
	}
	if value == "image/vnd.microsoft.icon" {
		return "image/x-icon"
	}
	return value
}

func isAllowedAssetContentType(assetType, value string) bool {
	switch value {
	case "image/jpeg", "image/png", "image/webp", "image/gif":
		return true
	case "image/x-icon":
		return assetType == "favicon"
	default:
		return false
	}
}

func writeSiteError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrInvalidInput):
		httpserver.WriteError(w, r, http.StatusBadRequest, "invalid_site_input", "Site input is invalid.")
	case errors.Is(err, distribution.ErrIntakeDestinationUnavailable):
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "lead_intake_destination_unavailable", "The contact destination is unavailable.")
	case errors.Is(err, ErrSiteNotFound):
		httpserver.WriteError(w, r, http.StatusNotFound, "site_not_found", "Site was not found.")
	case errors.Is(err, ErrSitePublicationAddressRequired):
		httpserver.WriteError(w, r, http.StatusUnprocessableEntity, "site_publication_address_required", "Informe um endereço Vimob válido ou verifique o domínio próprio para manter o site no ar.")
	case errors.Is(err, ErrSiteSlugInUse):
		httpserver.WriteError(w, r, http.StatusConflict, "site_slug_in_use", "Este endereço Vimob já está em uso.")
	case errors.Is(err, ErrSiteDomainInUse):
		httpserver.WriteError(w, r, http.StatusConflict, "site_domain_in_use", "Este domínio já está em uso.")
	case errors.Is(err, ErrDomainChallengeChanged):
		httpserver.WriteError(w, r, http.StatusConflict, "site_domain_challenge_changed", "O domínio ou o desafio mudou. Confira a configuração e tente novamente.")
	case errors.Is(err, ErrMenuItemNotFound):
		httpserver.WriteError(w, r, http.StatusNotFound, "site_menu_item_not_found", "Site menu item was not found.")
	case errors.Is(err, ErrSearchFilterNotFound):
		httpserver.WriteError(w, r, http.StatusNotFound, "site_search_filter_not_found", "Site search filter was not found.")
	case errors.Is(err, ErrStorageNotConfigured):
		httpserver.WriteError(w, r, http.StatusInternalServerError, "site_storage_not_configured", "Site storage is not configured.")
	case errors.Is(err, ErrStorageOperation):
		httpserver.WriteError(w, r, http.StatusBadGateway, "site_storage_failed", "Site storage operation failed.")
	case errors.Is(err, ErrPublicRateLimited):
		httpserver.WriteError(w, r, http.StatusTooManyRequests, "site_contact_rate_limited", "Muitas tentativas. Aguarde um minuto e tente novamente.")
	case errors.Is(err, tenant.ErrOrganizationAccessDenied):
		httpserver.WriteError(w, r, http.StatusForbidden, "permission_denied", "You do not have permission to perform this action.")
	default:
		httpserver.WriteError(w, r, http.StatusInternalServerError, "site_operation_failed", "Unable to complete site operation.")
	}
}
