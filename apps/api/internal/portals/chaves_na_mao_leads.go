package portals

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/distribution"
)

// portalLeadProvider names the portal that delivered a lead. Key is stored in
// leads.source, lead_entry_events.provider and portal_webhook_events.portal.
type portalLeadProvider struct {
	Key   string
	Label string
}

var (
	grupoOLXLeadProvider    = portalLeadProvider{Key: "grupo_olx", Label: "Grupo OLX"}
	chavesNaMaoLeadProvider = portalLeadProvider{Key: "chaves_na_mao", Label: "Chaves na Mão"}
)

// Chaves na Mao lead contract (github.com/chavesnamao/documentation,
// lead-documentation): POST JSON, User-Agent chavesnamao-leads-api and
// Authorization: Basic base64(email:token), where email and token belong to the
// advertiser account. The token is stored only as a SHA-256 digest.
const (
	chavesNaMaoLeadTokenHashScope = "sha256:"
	chavesNaMaoLeadEmailSetting   = "lead_account_email"
	maxChavesNaMaoLeadTokenRunes  = 512
)

// Brazil has no daylight saving time since 2019; the provider sends local
// "Y-m-d H:i:s" timestamps without an offset.
var chavesNaMaoTimeZone = time.FixedZone("America/Sao_Paulo", -3*60*60)

func hashChavesNaMaoLeadToken(token string) string {
	sum := sha256.Sum256([]byte(strings.TrimSpace(token)))
	return chavesNaMaoLeadTokenHashScope + hex.EncodeToString(sum[:])
}

func normalizeChavesNaMaoLeadToken(token string) (string, error) {
	token = strings.TrimSpace(token)
	if token == "" || !utf8.ValidString(token) || utf8.RuneCountInString(token) > maxChavesNaMaoLeadTokenRunes ||
		strings.ContainsAny(token, ": \t\r\n") {
		return "", ErrInvalidInput
	}
	return token, nil
}

// validChavesNaMaoLeadAuthorization checks Basic base64(email:token) against
// the account e-mail and the stored token digest.
func validChavesNaMaoLeadAuthorization(header string, accountEmail string, tokenHash string) bool {
	accountEmail = strings.TrimSpace(accountEmail)
	tokenHash = strings.TrimSpace(tokenHash)
	if accountEmail == "" || !strings.HasPrefix(tokenHash, chavesNaMaoLeadTokenHashScope) {
		return false
	}
	header = strings.TrimSpace(header)
	if len(header) < 6 || !strings.EqualFold(header[:6], "basic ") {
		return false
	}
	decoded, err := base64.StdEncoding.DecodeString(strings.TrimSpace(header[6:]))
	if err != nil {
		return false
	}
	email, token, found := strings.Cut(string(decoded), ":")
	if !found || strings.TrimSpace(token) == "" {
		return false
	}
	emailMatches := strings.EqualFold(strings.TrimSpace(email), accountEmail)
	tokenMatches := subtle.ConstantTimeCompare([]byte(hashChavesNaMaoLeadToken(token)), []byte(tokenHash)) == 1
	return emailMatches && tokenMatches
}

type chavesNaMaoLeadIntegration struct {
	publicIntegration
	AccountEmail string
	TokenHash    string
}

func (repo Repository) chavesNaMaoIntegrationByWebhookToken(ctx context.Context, token string) (chavesNaMaoLeadIntegration, error) {
	token = strings.TrimSpace(token)
	if token == "" || utf8.RuneCountInString(token) > 128 {
		return chavesNaMaoLeadIntegration{}, ErrNotFound
	}
	var integration chavesNaMaoLeadIntegration
	var settingsRaw []byte
	err := repo.db.Pool().QueryRow(ctx, `
		select
			pi.id::text,
			pi.organization_id::text,
			pi.status,
			pi.is_active,
			coalesce(organization.is_active, false),
			coalesce(pi.default_pipeline_id::text, ''),
			coalesce(pi.default_stage_id::text, ''),
			coalesce(pi.default_assigned_user_id::text, ''),
			coalesce(pi.default_round_robin_id::text, ''),
			pi.settings,
			coalesce(pi.lead_webhook_secret_ref, ''),
			pi.created_at
		from public.portal_integrations pi
		join public.organizations organization on organization.id = pi.organization_id
		where pi.webhook_token = $1
		  and pi.portal = 'chaves_na_mao'
		limit 1
	`, token).Scan(
		&integration.ID,
		&integration.OrganizationID,
		&integration.Status,
		&integration.IsActive,
		&integration.OrganizationActive,
		&integration.DefaultPipelineID,
		&integration.DefaultStageID,
		&integration.DefaultAssignedUserID,
		&integration.DefaultRoundRobinID,
		&settingsRaw,
		&integration.TokenHash,
		&integration.FeedPublishedAt,
	)
	if errors.Is(err, pgx.ErrNoRows) {
		return chavesNaMaoLeadIntegration{}, ErrNotFound
	}
	if err != nil {
		return chavesNaMaoLeadIntegration{}, err
	}
	settings := map[string]any{}
	_ = json.Unmarshal(settingsRaw, &settings)
	integration.AccountEmail, _ = settings[chavesNaMaoLeadEmailSetting].(string)
	integration.Settings, err = normalizeChavesNaMaoSettings(settings, false)
	if err != nil || integration.Settings == nil {
		integration.Settings = map[string]any{}
	}
	integration.ModuleEnabled, err = repo.portalModuleEnabled(ctx, integration.OrganizationID)
	if err != nil {
		return chavesNaMaoLeadIntegration{}, err
	}
	return integration, nil
}

type chavesNaMaoLead struct {
	ID              string
	Name            string
	Email           string
	Phone           string
	Message         string
	OccurredAt      string
	ProposeTypeName string
	AdID            string
	AdTitle         string
	AdReference     string
	AdRealtyType    string
	AdPurpose       string
	AdURL           string
	AdValue         any
	ClientName      string
	ClientDocument  string
	Body            map[string]any
}

func parseChavesNaMaoLead(payload []byte) (chavesNaMaoLead, error) {
	var body map[string]any
	if err := json.Unmarshal(payload, &body); err != nil || body == nil {
		return chavesNaMaoLead{}, ErrInvalidInput
	}
	segment := strings.ToUpper(strings.TrimSpace(firstText(body, "segment")))
	if segment != "" && segment != "REALTY" {
		// Vehicle leads are not part of a real-estate CRM.
		return chavesNaMaoLead{}, ErrInvalidInput
	}
	id := strings.TrimSpace(firstText(body, "id"))
	if id == "" || utf8.RuneCountInString(id) > maxGrupoOLXProviderIDRunes {
		return chavesNaMaoLead{}, ErrInvalidInput
	}
	ad := objectValue(body["ad"])
	client := objectValue(body["client"])
	lead := chavesNaMaoLead{
		ID:              id,
		Name:            truncatePortalRunes(firstText(body, "name"), 180),
		Email:           normalizeGrupoOLXLeadEmail(firstText(body, "email")),
		Phone:           normalizeChavesNaMaoLeadPhone(firstText(body, "phone")),
		Message:         truncatePortalRunes(firstText(body, "message"), 2000),
		OccurredAt:      parseChavesNaMaoTimestamp(firstText(body, "createdAt", "sendAt")),
		ProposeTypeName: truncatePortalRunes(firstText(body, "proposeTypeName"), 80),
		AdID:            truncatePortalRunes(firstText(ad, "id"), 80),
		AdTitle:         truncatePortalRunes(firstText(ad, "title"), 300),
		AdReference:     truncatePortalRunes(firstText(ad, "reference"), 80),
		AdRealtyType:    truncatePortalRunes(firstText(ad, "realtyType"), 80),
		AdPurpose:       truncatePortalRunes(firstText(ad, "purpose"), 80),
		AdURL:           truncatePortalRunes(firstText(ad, "url"), 2048),
		AdValue:         ad["value"],
		ClientName:      truncatePortalRunes(firstText(client, "name"), 200),
		ClientDocument:  truncatePortalRunes(firstText(client, "document"), 40),
		Body:            body,
	}
	if lead.Phone == "" && lead.Email == "" {
		return chavesNaMaoLead{}, ErrInvalidInput
	}
	return lead, nil
}

func normalizeChavesNaMaoLeadPhone(value string) string {
	phone := onlyDigits(value)
	if strings.HasPrefix(phone, "55") && len(phone) >= 12 {
		phone = phone[2:]
	}
	if len(phone) < 8 || len(phone) > 40 {
		return ""
	}
	return phone
}

func parseChavesNaMaoTimestamp(value string) string {
	value = strings.TrimSpace(value)
	if value == "" {
		return ""
	}
	for _, layout := range []string{time.DateTime, time.RFC3339Nano, time.RFC3339} {
		var parsed time.Time
		var err error
		if layout == time.DateTime {
			parsed, err = time.ParseInLocation(layout, value, chavesNaMaoTimeZone)
		} else {
			parsed, err = time.Parse(layout, value)
		}
		if err == nil {
			return parsed.UTC().Format(time.RFC3339Nano)
		}
	}
	return ""
}

// findChavesNaMaoProperty links a lead to the advertised property: the feed
// sends publication.client_listing_id as <referencia>, which the provider
// returns as ad.reference. The property code is accepted as a fallback.
func findChavesNaMaoProperty(ctx context.Context, tx pgx.Tx, integration publicIntegration, reference string) (*string, *string, error) {
	reference = strings.TrimSpace(reference)
	if reference == "" {
		return nil, nil, nil
	}
	var propertyID, propertyCode string
	err := tx.QueryRow(ctx, `
		select property.id::text, coalesce(property.code, '')
		from public.portal_listing_publications publication
		join public.properties property
		  on property.organization_id = publication.organization_id
		 and property.id = publication.property_id
		where publication.integration_id = $1::uuid
		  and publication.client_listing_id = $2
		order by publication.is_enabled desc, publication.updated_at desc
		limit 1
	`, integration.ID, reference).Scan(&propertyID, &propertyCode)
	if errors.Is(err, pgx.ErrNoRows) {
		err = tx.QueryRow(ctx, `
			select property.id::text, coalesce(property.code, '')
			from public.properties property
			where property.organization_id = $1::uuid
			  and property.code = $2
			limit 1
		`, integration.OrganizationID, reference).Scan(&propertyID, &propertyCode)
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, &reference, nil
	}
	if err != nil {
		return nil, nil, err
	}
	if propertyCode == "" {
		propertyCode = reference
	}
	return &propertyID, &propertyCode, nil
}

func (repo Repository) ProcessChavesNaMaoLead(ctx context.Context, token string, authorization string, payload []byte) (leadWebhookResult, error) {
	if err := repo.requireChavesNaMaoHomologation(); err != nil {
		return leadWebhookResult{}, err
	}
	integration, err := repo.chavesNaMaoIntegrationByWebhookToken(ctx, token)
	if err != nil {
		return leadWebhookResult{}, err
	}
	if !validChavesNaMaoLeadAuthorization(authorization, integration.AccountEmail, integration.TokenHash) {
		return leadWebhookResult{}, ErrUnauthorized
	}
	// Leads are accepted while the account is paused so in-flight deliveries
	// are not lost; a draft integration was never connected to the provider.
	if integration.Status == "draft" || !integration.OrganizationActive || !integration.ModuleEnabled {
		return leadWebhookResult{}, ErrModuleUnavailable
	}
	lead, err := parseChavesNaMaoLead(payload)
	if err != nil {
		return leadWebhookResult{}, err
	}

	tx, err := repo.db.Pool().Begin(ctx)
	if err != nil {
		return leadWebhookResult{}, err
	}
	defer tx.Rollback(ctx)

	provider := chavesNaMaoLeadProvider
	eventID, existingLeadID, existingPropertyID, duplicate, err := insertWebhookEvent(
		ctx, tx, integration.publicIntegration, provider.Key, "lead", lead.ID, payload,
	)
	if err != nil {
		return leadWebhookResult{}, err
	}
	if duplicate {
		if err := tx.Commit(ctx); err != nil {
			return leadWebhookResult{}, err
		}
		return leadWebhookResult{
			EventID: eventID, LeadID: existingLeadID, PropertyID: existingPropertyID,
			Duplicate: true, Linked: existingPropertyID != nil,
		}, nil
	}

	propertyID, propertyCode, err := findChavesNaMaoProperty(ctx, tx, integration.publicIntegration, lead.AdReference)
	if err != nil {
		return leadWebhookResult{}, err
	}
	unlinked := propertyID == nil
	destination, err := repo.resolvePortalDestination(ctx, tx, integration.publicIntegration)
	if err != nil {
		return leadWebhookResult{}, err
	}
	businessType := portalBusinessType(lead.AdPurpose)
	destination, err = resolveAutomaticPortalIntakeDestination(ctx, tx, integration.OrganizationID, destination, portalIntake{
		Provider:     provider.Key,
		BusinessType: businessType,
		PropertyID:   propertyID,
		AnyPipeline:  integration.DefaultPipelineID == "" && integration.DefaultAssignedUserID == "",
	})
	if err != nil {
		return leadWebhookResult{}, err
	}

	sourceDetail := lead.ProposeTypeName
	if sourceDetail == "" {
		sourceDetail = provider.Label
	}
	message := lead.Message
	if message == "" && lead.AdTitle != "" {
		message = "Interesse no anúncio: " + lead.AdTitle
	}
	leadMetadata := map[string]any{
		"provider":              provider.Key,
		"origin_lead_id":        lead.ID,
		"client_listing_id":     lead.AdReference,
		"property_code":         lead.AdReference,
		"origin_listing_id":     lead.AdID,
		"listing_title":         lead.AdTitle,
		"listing_url":           lead.AdURL,
		"listing_value":         lead.AdValue,
		"realty_type":           lead.AdRealtyType,
		"transaction_type":      lead.AdPurpose,
		"portal_business_type":  businessType,
		"lead_type":             lead.ProposeTypeName,
		"advertiser_name":       lead.ClientName,
		"advertiser_document":   lead.ClientDocument,
		"provider_occurred_at":  lead.OccurredAt,
		"webhook_payload":       lead.Body,
		"distribution_deferred": true,
	}
	intakeScopeKey := portalLeadIntakeScopeKey(destination.RoundRobinID)
	leadMetadata["intake_scope_key"] = intakeScopeKey
	if destination.RoundRobinID != "" {
		leadMetadata["origin_round_robin_id"] = destination.RoundRobinID
	}
	if unlinked {
		leadMetadata["unlinked_reason"] = "listing_not_found"
	}
	metadataJSON, _ := json.Marshal(leadMetadata)
	leadID, reentry, err := repo.persistPortalLead(
		ctx, tx, provider, integration.publicIntegration, destination, lead.ID, lead.Name, lead.Email, lead.Phone,
		sourceDetail, message, lead.OccurredAt, propertyID, propertyCode, metadataJSON,
	)
	if err != nil {
		return leadWebhookResult{}, err
	}
	if _, err := tx.Exec(ctx, `
		insert into public.lead_meta (organization_id, lead_id, platform, form_id, payload)
		values ($1::uuid, $2::uuid, $5, $3, $4::jsonb)
		on conflict (lead_id) do update
		set platform = excluded.platform,
		    form_id = excluded.form_id,
		    payload = excluded.payload,
		    updated_at = now()
	`, integration.OrganizationID, leadID, lead.ID, string(metadataJSON), provider.Key); err != nil {
		return leadWebhookResult{}, err
	}
	var roundRobinID *string
	if destination.RoundRobinID != "" {
		roundRobinID = &destination.RoundRobinID
	}
	distributionSource := provider.Key
	if _, err := distribution.Distribute(ctx, tx, distribution.Request{
		OrganizationID:     integration.OrganizationID,
		LeadID:             leadID,
		IdempotencyKey:     "portal:" + eventID,
		RoundRobinID:       roundRobinID,
		RoundRobinResolved: destination.RoundRobinResolved,
		PreserveAssignee:   preserveAssigneeForPortalIntake(reentry, destination),
		Source:             &distributionSource,
		OccurredAt:         time.Now().UTC(),
	}); err != nil {
		return leadWebhookResult{}, err
	}
	if _, err := tx.Exec(ctx, `
		update public.portal_webhook_events
		set processing_status = 'processed',
		    lead_id = $2::uuid,
		    property_id = nullif($3, '')::uuid,
		    processed_at = now()
		where id = $1::uuid
	`, eventID, leadID, nullableStringValue(propertyID)); err != nil {
		return leadWebhookResult{}, err
	}
	if _, err := tx.Exec(ctx, `
		update public.portal_integrations
		set last_lead_received_at = now(),
		    status = case when is_active and status <> 'paused' then 'connected' else status end,
		    last_sync_status = case when $2::boolean then 'lead_received_unlinked' else last_sync_status end,
		    last_error = case when $2::boolean
		      then left('Lead recebido sem vínculo com imóvel para a referência ' || coalesce(nullif($3, ''), '(vazia)'), 4000)
		      else last_error end,
		    updated_at = now()
		where id = $1::uuid
	`, integration.ID, unlinked, lead.AdReference); err != nil {
		return leadWebhookResult{}, err
	}
	if err := distribution.ValidatePersistedIntakeDestination(ctx, tx, integration.OrganizationID, leadID); err != nil {
		return leadWebhookResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return leadWebhookResult{}, err
	}
	return leadWebhookResult{EventID: eventID, LeadID: &leadID, PropertyID: propertyID, Linked: propertyID != nil}, nil
}
