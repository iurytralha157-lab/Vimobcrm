package webhooks

import (
	"context"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"net/mail"
	"strconv"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/distribution"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/pgvalue"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/propertyscope"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/publicingress"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

type Repository struct {
	db *dbpkg.Postgres
}

func NewRepository(db *dbpkg.Postgres) Repository {
	return Repository{db: db}
}

func (repo Repository) AllowIncomingWebhook(ctx context.Context, clientIP string, token string) error {
	token = strings.TrimSpace(token)
	if token == "" {
		return ErrInvalidToken
	}

	allowed, err := publicingress.Allow(
		ctx,
		repo.db.Pool(),
		"generic_webhook_ip",
		[]string{clientIP},
		300,
		time.Minute,
	)
	if err != nil {
		return err
	}
	if !allowed {
		return ErrRateLimited
	}

	allowed, err = publicingress.Allow(
		ctx,
		repo.db.Pool(),
		"generic_webhook_ip_token",
		[]string{clientIP, token},
		120,
		time.Minute,
	)
	if err != nil {
		return err
	}
	if !allowed {
		return ErrRateLimited
	}
	return nil
}

func (repo Repository) List(ctx context.Context, tenantContext tenant.Context) ([]map[string]any, error) {
	canReadProperties := propertyscope.CanRead(tenantContext)
	rows, err := repo.db.Pool().Query(ctx, `
		select jsonb_build_object(
			'id', w.id::text,
			'organization_id', w.organization_id::text,
			'name', w.name,
			'type', w.type,
			'api_token', w.api_token,
			'webhook_url', w.webhook_url,
			'target_pipeline_id', w.target_pipeline_id::text,
			'target_team_id', w.target_team_id::text,
			'target_stage_id', w.target_stage_id::text,
			'target_tag_ids', w.target_tag_ids,
			'target_property_id', case when pr.id is null then null else pr.id::text end,
			'target_user_id', to_jsonb(w)->>'target_user_id',
			'target_user', case when tu.id is null then null else jsonb_build_object('id', tu.id::text, 'name', tu.name) end,
			'field_mapping', case
				when pr.id is null then coalesce(w.field_mapping, '{}'::jsonb) - 'interest_property_id'
				else w.field_mapping
			end,
			'is_active', w.is_active,
			'leads_received', w.leads_received,
			'last_lead_at', w.last_lead_at,
			'last_triggered_at', w.last_triggered_at,
			'trigger_events', w.trigger_events,
			'delivery_generation', w.delivery_generation,
			'held_deliveries', (select count(*) from private.webhook_delivery_outbox as delivery
			  where delivery.organization_id = w.organization_id and delivery.webhook_id = w.id and delivery.status = 'held'),
			'created_at', w.created_at,
			'updated_at', w.updated_at,
			'created_by', w.created_by::text,
			'pipeline', case when p.id is null then null else jsonb_build_object('id', p.id::text, 'name', p.name) end,
			'team', case when t.id is null then null else jsonb_build_object('id', t.id::text, 'name', t.name) end,
			'stage', case when s.id is null then null else jsonb_build_object('id', s.id::text, 'name', s.name, 'color', s.color) end,
			'property', case when pr.id is null then null else jsonb_build_object('id', pr.id::text, 'code', pr.code, 'title', pr.title) end,
			'creator', case when u.id is null then null else jsonb_build_object('id', u.id::text, 'name', u.name) end
		)
		from public.webhooks_integrations w
		left join public.pipelines p
		  on p.id = w.target_pipeline_id and p.organization_id = w.organization_id
		left join public.teams t
		  on t.id = w.target_team_id and t.organization_id = w.organization_id
		left join public.stages s
		  on s.id = w.target_stage_id and s.organization_id = w.organization_id
		left join public.properties pr
		  on pr.id::text = coalesce(
			w.target_property_id::text,
			nullif(btrim(w.field_mapping->>'interest_property_id'), '')
		  )
		 and pr.organization_id = w.organization_id
		 and $2::boolean
		 and `+propertyscope.VisibilitySQL("pr", "$3", "$4", "$5")+`
		left join public.users u on u.id = w.created_by
		left join public.users tu on tu.id::text = to_jsonb(w)->>'target_user_id'
		where w.organization_id = $1::uuid
		order by w.created_at desc
	`,
		tenantContext.OrganizationID,
		canReadProperties,
		canReadProperties && propertyscope.CanViewAll(tenantContext),
		tenantContext.UserID,
		canReadProperties && propertyscope.CanViewTeam(tenantContext),
	)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	items := []map[string]any{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		var item map[string]any
		if err := json.Unmarshal(raw, &item); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}

func (repo Repository) Create(ctx context.Context, tenantContext tenant.Context, request WebhookRequest) (map[string]any, error) {
	request, err := normalizeWebhookCreateRequest(request)
	if err != nil {
		return nil, ErrInvalidInput
	}
	if err := repo.validateWebhookReferences(ctx, tenantContext, request); err != nil {
		return nil, err
	}
	token, err := generateToken()
	if err != nil {
		return nil, err
	}
	fieldMapping, _ := json.Marshal(emptyMapIfNil(request.FieldMapping))
	targetTags := request.TargetTagIDs
	if targetTags == nil {
		targetTags = []string{}
	}
	triggerEvents := request.TriggerEvents
	if triggerEvents == nil {
		triggerEvents = []string{}
	}

	var id string
	err = repo.db.Pool().QueryRow(ctx, `
		insert into public.webhooks_integrations (
			organization_id, name, type, api_token, target_pipeline_id, target_team_id,
			target_stage_id, target_tag_ids, target_property_id, field_mapping,
			webhook_url, trigger_events, created_by
		)
		values ($1::uuid, $2, $3, $4, $5::uuid, $6::uuid, $7::uuid, $8, $9::uuid, $10::jsonb, $11, $12, $13::uuid)
		returning id::text
	`, tenantContext.OrganizationID, *request.Name, *request.Type, token, cleanString(request.TargetPipelineID), cleanString(request.TargetTeamID), cleanString(request.TargetStageID), targetTags, cleanString(request.TargetPropertyID), string(fieldMapping), cleanString(request.WebhookURL), triggerEvents, tenantContext.UserID).Scan(&id)
	if err != nil {
		return nil, err
	}
	if targetUserID := cleanString(request.TargetUserID); targetUserID != nil {
		if err := repo.setWebhookTargetUser(ctx, tenantContext.OrganizationID, id, targetUserID); err != nil {
			return nil, err
		}
	}
	return repo.Get(ctx, tenantContext, id)
}

func (repo Repository) Get(ctx context.Context, tenantContext tenant.Context, id string) (map[string]any, error) {
	items, err := repo.List(ctx, tenantContext)
	if err != nil {
		return nil, err
	}
	for _, item := range items {
		if item["id"] == id {
			return item, nil
		}
	}
	return nil, ErrWebhookNotFound
}

func (repo Repository) Update(ctx context.Context, tenantContext tenant.Context, id string, request WebhookRequest) (map[string]any, error) {
	id, ok := normalizeUUID(id)
	if !ok {
		return nil, ErrInvalidInput
	}
	webhookType, currentURL, currentEvents, err := repo.currentWebhookContract(ctx, tenantContext, id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrWebhookNotFound
	}
	if err != nil {
		return nil, err
	}
	urlProvided, eventsProvided := request.WebhookURL != nil, request.TriggerEvents != nil
	request, err = normalizeWebhookUpdateRequest(request, webhookType, currentURL, currentEvents)
	if err != nil {
		return nil, err
	}
	if err := repo.validateWebhookReferences(ctx, tenantContext, request); err != nil {
		return nil, err
	}
	if !urlProvided {
		request.WebhookURL = nil
	}
	if !eventsProvided {
		request.TriggerEvents = nil
	}
	policy := "hold"
	if request.BacklogPolicy != nil {
		policy = *request.BacklogPolicy
	}
	var fieldMappingValue *string
	if request.FieldMapping != nil {
		fieldMapping, _ := json.Marshal(request.FieldMapping)
		value := string(fieldMapping)
		fieldMappingValue = &value
	}
	tag, err := repo.db.Pool().Exec(ctx, `
		with policy as materialized (select set_config('vimob.webhook_backlog_policy', $13, true))
		update public.webhooks_integrations
		set
			name = coalesce($3, name),
			is_active = coalesce($4, is_active),
			target_pipeline_id = case when $14 then null else coalesce($5::uuid, target_pipeline_id) end,
			target_team_id = case when $15 then null else coalesce($6::uuid, target_team_id) end,
			target_stage_id = case when $16 then null else coalesce($7::uuid, target_stage_id) end,
			target_tag_ids = coalesce($8, target_tag_ids),
			target_property_id = coalesce($9::uuid, target_property_id),
			field_mapping = coalesce($10::jsonb, field_mapping),
			webhook_url = coalesce($11, webhook_url),
			trigger_events = coalesce($12, trigger_events),
			updated_at = now()
		from policy
		where organization_id = $1::uuid
		  and id = $2::uuid
	`, tenantContext.OrganizationID, id, cleanString(request.Name), request.IsActive, cleanString(request.TargetPipelineID), cleanString(request.TargetTeamID), cleanString(request.TargetStageID), request.TargetTagIDs, cleanString(request.TargetPropertyID), fieldMappingValue, cleanString(request.WebhookURL), request.TriggerEvents, policy, clearsValue(request.TargetPipelineID), clearsValue(request.TargetTeamID), clearsValue(request.TargetStageID))
	if err != nil {
		return nil, webhookGenerationUpdateError(err)
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrWebhookNotFound
	}
	if request.TargetUserID != nil {
		if err := repo.setWebhookTargetUser(ctx, tenantContext.OrganizationID, id, cleanString(request.TargetUserID)); err != nil {
			return nil, err
		}
	}
	return repo.Get(ctx, tenantContext, id)
}

func (repo Repository) Delete(ctx context.Context, tenantContext tenant.Context, id string) error {
	id, ok := normalizeUUID(id)
	if !ok {
		return ErrInvalidInput
	}
	tag, err := repo.db.Pool().Exec(ctx, `delete from public.webhooks_integrations where organization_id = $1::uuid and id = $2::uuid`, tenantContext.OrganizationID, id)
	if err != nil {
		return err
	}
	if tag.RowsAffected() == 0 {
		return ErrWebhookNotFound
	}
	return nil
}

func (repo Repository) RegenerateToken(ctx context.Context, tenantContext tenant.Context, id, backlogPolicy string) (map[string]any, error) {
	id, ok := normalizeUUID(id)
	if !ok {
		return nil, ErrInvalidInput
	}
	policy, err := normalizeWebhookBacklogPolicy(backlogPolicy)
	if err != nil {
		return nil, err
	}
	token, err := generateToken()
	if err != nil {
		return nil, err
	}
	tag, err := repo.db.Pool().Exec(ctx, `
		with policy as materialized (select set_config('vimob.webhook_backlog_policy', $4, true))
		update public.webhooks_integrations
		set api_token = $3,
		    updated_at = now()
		from policy
		where organization_id = $1::uuid
		  and id = $2::uuid
	`, tenantContext.OrganizationID, id, token, policy)
	if err != nil {
		return nil, webhookGenerationUpdateError(err)
	}
	if tag.RowsAffected() == 0 {
		return nil, ErrWebhookNotFound
	}
	return repo.Get(ctx, tenantContext, id)
}

func webhookGenerationUpdateError(err error) error {
	var databaseError *pgconn.PgError
	if errors.As(err, &databaseError) && databaseError.Code == "55000" && databaseError.Message == "webhook_backlog_not_drained" {
		return ErrWebhookBacklogNotDrained
	}
	return err
}

func (repo Repository) ReceiveLead(
	ctx context.Context,
	token string,
	idempotencyKey string,
	payload map[string]any,
) (IncomingLeadResult, error) {
	token = strings.TrimSpace(token)
	if token == "" {
		return IncomingLeadResult{}, ErrInvalidToken
	}
	idempotencyKey = strings.TrimSpace(idempotencyKey)
	var providerEventID *string
	if idempotencyKey != "" {
		providerEventID = &idempotencyKey
	}

	webhook, err := repo.findIncomingWebhookByToken(ctx, token)
	if err != nil {
		return IncomingLeadResult{}, err
	}
	webhookID := webhook.ID
	return repo.receiveLead(ctx, webhook, payload, leadIngressOptions{
		Source:                "webhook",
		Provider:              "generic_webhook",
		ProviderEventID:       providerEventID,
		SourceWebhookID:       &webhookID,
		IncrementWebhookStats: true,
	})
}

// ReceiveAPILead uses the same transactional intake path as generic webhooks,
// including canonical distribution and lead-entry accounting. The API key ID
// scopes idempotency without ever persisting the raw credential.
func (repo Repository) ReceiveAPILead(
	ctx context.Context,
	organizationID string,
	apiKeyID string,
	idempotencyKey string,
	payload map[string]any,
	destination APIKeyDestination,
) (IncomingLeadResult, error) {
	organizationID, organizationOK := normalizeUUID(organizationID)
	apiKeyID, apiKeyOK := normalizeUUID(apiKeyID)
	idempotencyKey = strings.TrimSpace(idempotencyKey)
	if !organizationOK || !apiKeyOK || len(idempotencyKey) < 8 || len(idempotencyKey) > 128 {
		return IncomingLeadResult{}, ErrInvalidInput
	}
	for _, character := range idempotencyKey {
		if character < 0x21 || character > 0x7e {
			return IncomingLeadResult{}, ErrInvalidInput
		}
	}

	return repo.receiveLead(ctx, incomingWebhook{
		ID:               apiKeyID,
		OrganizationID:   organizationID,
		Name:             "API publica",
		TargetPipelineID: cleanString(&destination.PipelineID),
		TargetStageID:    cleanString(&destination.StageID),
		TargetUserID:     cleanString(&destination.UserID),
		FieldMapping:     map[string]string{},
	}, payload, leadIngressOptions{
		Source:          "api",
		Provider:        "public_api",
		ProviderEventID: &idempotencyKey,
		RequirePhone:    true,
	})
}

func (repo Repository) receiveLead(
	ctx context.Context,
	webhook incomingWebhook,
	payload map[string]any,
	options leadIngressOptions,
) (IncomingLeadResult, error) {
	result, err := repo.receiveLeadWithIdentityMode(ctx, webhook, payload, options, nil)
	constraintName := webhookLeadPhoneUniqueViolationConstraint(err)
	if constraintName == "" {
		return result, err
	}
	legacyIdentity := constraintName == "leads_org_phone_unique"
	return repo.receiveLeadWithIdentityMode(ctx, webhook, payload, options, &legacyIdentity)
}

func (repo Repository) receiveLeadWithIdentityMode(
	ctx context.Context,
	webhook incomingWebhook,
	payload map[string]any,
	options leadIngressOptions,
	forceLegacyIdentity *bool,
) (IncomingLeadResult, error) {
	if payload == nil {
		payload = map[string]any{}
	}
	options.Source = strings.TrimSpace(options.Source)
	options.Provider = strings.TrimSpace(options.Provider)
	if options.Source == "" || options.Provider == "" {
		return IncomingLeadResult{}, ErrInvalidInput
	}

	name := mappedPayloadString(webhook, payload, "name", "name", "nome", "full_name", "fullName")
	if name == nil || len([]rune(*name)) < 2 {
		return IncomingLeadResult{}, ErrInvalidInput
	}

	email := mappedPayloadString(webhook, payload, "email", "email")
	phone, err := mappedPayloadPhone(webhook, payload)
	if err != nil {
		return IncomingLeadResult{}, err
	}
	if options.RequirePhone && phone == nil {
		return IncomingLeadResult{}, ErrInvalidInput
	}
	message := mappedPayloadString(webhook, payload, "message", "message", "mensagem", "contact_notes", "notes")
	propertyCode := mappedPayloadString(webhook, payload, "property_code", "property_code", "propertyCode", "codigo_imovel")
	sourceDetail := mappedPayloadString(webhook, payload, "form_name", "form_name", "formName", "source_detail")
	if sourceDetail == nil {
		sourceDetail = &webhook.Name
	}
	propertyID := resolveWebhookPropertyID(webhook, payload)
	extras := readIntakeLeadExtras(webhook, payload)

	campaignID := payloadString(payload, "campaign_id", "campaignId")
	campaignName := payloadString(payload, "campaign_name", "campaignName")
	adsetID := payloadString(payload, "adset_id", "adsetId")
	adsetName := payloadString(payload, "adset_name", "adsetName")
	adID := payloadString(payload, "ad_id", "adId")
	adName := payloadString(payload, "ad_name", "adName")
	formID := payloadString(payload, "form_id", "formId")
	providerEventID := options.ProviderEventID
	if providerEventID == nil {
		providerEventID = payloadString(payload,
			"event_id", "eventId",
			"submission_id", "submissionId",
			"leadgen_id", "leadgenId",
			"external_id", "externalId",
		)
	}
	utmSource := payloadString(payload, "utm_source", "utmSource")
	utmMedium := payloadString(payload, "utm_medium", "utmMedium")
	utmCampaign := payloadString(payload, "utm_campaign", "utmCampaign")
	utmTerm := payloadString(payload, "utm_term", "utmTerm")
	utmContent := payloadString(payload, "utm_content", "utmContent")
	if err := validateIncomingLeadFields(
		*name,
		email,
		phone,
		message,
		propertyCode,
		sourceDetail,
		providerEventID,
		campaignID,
		campaignName,
		adsetID,
		adsetName,
		adID,
		adName,
		formID,
		utmSource,
		utmMedium,
		utmCampaign,
		utmContent,
		utmTerm,
	); err != nil {
		return IncomingLeadResult{}, err
	}
	payloadJSON, _ := json.Marshal(payload)
	providerEventKey := webhookProviderEventKey(webhook.ID, providerEventID)

	metadata := map[string]any{
		"source":                options.Source,
		"provider":              options.Provider,
		"provider_event_id":     nullableString(providerEventKey),
		"external_event_id":     nullableString(providerEventID),
		"integration_id":        webhook.ID,
		"integration_name":      webhook.Name,
		"payload":               payload,
		"distribution_deferred": true,
	}
	if options.SourceWebhookID != nil {
		metadata["webhook_id"] = *options.SourceWebhookID
		metadata["webhook_name"] = webhook.Name
	} else {
		metadata["api_key_id"] = webhook.ID
	}
	if formAnswers := webhookFormAnswers(payload); len(formAnswers) > 0 {
		metadata["form_answers"] = formAnswers
	}
	if extras.BusinessType != nil {
		// Read by the "portal" condition of the distribution queues (webhook and API count as one origin there).
		metadata["portal_business_type"] = *extras.BusinessType
	}
	if extras.RawBusiness != nil {
		metadata["transaction_type"] = *extras.RawBusiness
	}
	if extras.CPF != nil {
		// Same place the lead form keeps the CPF. On re-entry the SQL merges it without replacing a CPF already saved.
		metadata["profile"] = map[string]any{"personType": "individual", "cpf": *extras.CPF}
	}
	occurredAt := webhookOccurredAt(payload)

	tx, err := repo.db.Pool().Begin(ctx)
	if err != nil {
		return IncomingLeadResult{}, err
	}
	defer tx.Rollback(ctx)
	if propertyID != nil {
		var propertyExists bool
		if err := tx.QueryRow(ctx, `
			select exists (
				select 1
				from public.properties property
				where property.organization_id = $1::uuid
				  and property.id = $2::uuid
			)
		`, webhook.OrganizationID, *propertyID).Scan(&propertyExists); err != nil {
			return IncomingLeadResult{}, err
		}
		if !propertyExists {
			return IncomingLeadResult{}, ErrInvalidInput
		}
	}

	if providerEventKey != nil {
		if _, err := tx.Exec(ctx, `
			select pg_advisory_xact_lock(
				hashtextextended('lead-entry:' || $3 || ':' || $1 || ':' || $2, 0)
			)
		`, webhook.OrganizationID, *providerEventKey, options.Provider); err != nil {
			return IncomingLeadResult{}, err
		}

		var duplicateLeadID string
		var duplicatePayloadMatches bool
		var duplicateWasReentry bool
		err := tx.QueryRow(ctx, `
			select lead_id::text, payload = $4::jsonb, entry_type = 'reentry'
			from public.lead_entry_events
			where organization_id = $1::uuid
			  and provider = $3
			  and provider_event_id = $2
			  and is_countable = true
			order by occurred_at, created_at, id
			limit 1
		`, webhook.OrganizationID, *providerEventKey, options.Provider, string(payloadJSON)).Scan(
			&duplicateLeadID,
			&duplicatePayloadMatches,
			&duplicateWasReentry,
		)
		if err == nil {
			if !duplicatePayloadMatches {
				return IncomingLeadResult{}, ErrIdempotencyConflict
			}
			return IncomingLeadResult{
				OK:             true,
				OrganizationID: webhook.OrganizationID,
				LeadID:         duplicateLeadID,
				Reentry:        duplicateWasReentry,
				Idempotent:     true,
				Message:        "Evento ja processado",
			}, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return IncomingLeadResult{}, err
		}
	}

	pipelineID, stageID, err := repo.resolveWebhookDestination(ctx, tx, webhook)
	if err != nil {
		return IncomingLeadResult{}, err
	}
	intakeDestination, err := distribution.ResolveIntakeDestination(ctx, tx, distribution.IntakeContext{
		OrganizationID:       webhook.OrganizationID,
		PipelineID:           pipelineID,
		Source:               options.Source,
		PropertyID:           propertyID,
		InterestPropertyID:   propertyID,
		TagIDs:               webhook.TargetTagIDs,
		FormID:               formID,
		SourceWebhookID:      options.SourceWebhookID,
		WebsiteCategory:      sourceDetail,
		UTMCampaign:          utmCampaign,
		LeadMetaCampaignName: campaignName,
		MetaCampaignID:       campaignID,
		PortalBusinessType:   extras.BusinessType,
	})
	if err != nil {
		return IncomingLeadResult{}, err
	}
	fixedAssigneeID, err := resolveFixedIntakeAssignee(ctx, tx, webhook)
	if err != nil {
		return IncomingLeadResult{}, err
	}
	if fixedAssigneeID != nil {
		// A fixed broker skips the queues: the lead is assigned on insert and
		// distribution only confirms it ("already_assigned").
		intakeDestination.RoundRobinID = nil
		intakeDestination.Resolved = true
		metadata["fixed_assignee_id"] = *fixedAssigneeID
	} else if webhook.TargetUserID != nil {
		metadata["fixed_assignee_unavailable"] = true
	}
	intakeScopeKey := distribution.IntakeScopeKey(intakeDestination.RoundRobinID)
	metadata["intake_scope_key"] = intakeScopeKey
	if intakeDestination.RoundRobinID != nil {
		metadata["origin_round_robin_id"] = *intakeDestination.RoundRobinID
	}
	metadataJSON, _ := json.Marshal(metadata)

	legacyIdentity := false
	if forceLegacyIdentity != nil {
		legacyIdentity = *forceLegacyIdentity
	} else {
		legacyIdentity, err = legacyWebhookLeadPhoneUniquenessActive(ctx, tx)
		if err != nil {
			return IncomingLeadResult{}, err
		}
	}
	if phone != nil {
		if err := lockWebhookLeadIntakeIdentity(ctx, tx, webhook.OrganizationID, *phone, intakeScopeKey, legacyIdentity); err != nil {
			return IncomingLeadResult{}, err
		}
	}

	var existingLeadID string
	if legacyIdentity {
		existingLeadID, err = repo.findExistingLeadByPhoneLegacy(ctx, tx, webhook.OrganizationID, phone)
	} else {
		existingLeadID, err = repo.findExistingLeadByPhone(ctx, tx, webhook.OrganizationID, phone, intakeScopeKey)
	}
	if err != nil {
		return IncomingLeadResult{}, err
	}

	reentry := existingLeadID != ""
	leadID := existingLeadID
	if reentry {
		_, err = tx.Exec(ctx, `
			update public.leads
			set name = $3,
			    email = coalesce($4, email),
			    phone = coalesce($5, phone),
			    source = coalesce(nullif(source, ''), $23),
			    source_detail = coalesce(source_detail, $6),
			    source_webhook_id = coalesce(source_webhook_id, $7::uuid),
			    message = coalesce($8, message),
			    property_code = coalesce($9, property_code),
			    property_id = coalesce($10::uuid, property_id),
			    interest_property_id = coalesce($10::uuid, interest_property_id),
			    meta_campaign_id = coalesce(meta_campaign_id, $11),
			    meta_adset_id = coalesce(meta_adset_id, $12),
			    meta_ad_id = coalesce(meta_ad_id, $13),
			    meta_form_id = coalesce(meta_form_id, $14),
			    utm_source = coalesce(utm_source, $15),
			    utm_medium = coalesce(utm_medium, $16),
			    utm_campaign = coalesce(utm_campaign, $17),
			    utm_term = coalesce(utm_term, $18),
			    utm_content = coalesce(utm_content, $19),
			    pipeline_id = coalesce($20::uuid, pipeline_id),
			    stage_id = coalesce($21::uuid, stage_id),
			    stage_entered_at = case
			      when $21::uuid is null or stage_id is not distinct from $21::uuid then stage_entered_at
			      else now()
			    end,
			    board_order_at = now(),
			    metadata = coalesce(metadata, '{}'::jsonb)
			      || ($22::jsonb - 'intake_scope_key' - 'origin_round_robin_id' - 'profile')
			      || case
			        when $22::jsonb ? 'profile'
			          then jsonb_build_object('profile', ($22::jsonb -> 'profile') || coalesce(metadata -> 'profile', '{}'::jsonb))
			        else '{}'::jsonb
			      end,
			    renda_familiar = coalesce($24, renda_familiar),
			    valor_interesse = coalesce($25::numeric, valor_interesse),
			    cidade = coalesce($26, cidade),
			    uf = coalesce($27, uf),
			    bairro = coalesce($28, bairro),
			    assigned_at = case
			      when assigned_user_id is null and $29::uuid is not null then now()
			      else assigned_at
			    end,
			    assigned_user_id = coalesce(assigned_user_id, $29::uuid),
			    last_entry_at = now(),
			    reentry_count = coalesce(reentry_count, 0) + 1,
			    updated_at = now()
			where organization_id = $1::uuid
			  and id = $2::uuid
		`, webhook.OrganizationID, leadID, *name, nullableString(email), nullableString(phone), nullableString(sourceDetail), nullableString(options.SourceWebhookID), nullableString(message), nullableString(propertyCode), nullableString(propertyID), nullableString(campaignID), nullableString(adsetID), nullableString(adID), nullableString(formID), nullableString(utmSource), nullableString(utmMedium), nullableString(utmCampaign), nullableString(utmTerm), nullableString(utmContent), nullableString(pipelineID), nullableString(stageID), string(metadataJSON), options.Source, nullableString(extras.Income), nullableFloat(extras.InterestValue), nullableString(extras.City), nullableString(extras.State), nullableString(extras.Neighborhood), nullableString(fixedAssigneeID))
	} else {
		err = tx.QueryRow(ctx, `
			insert into public.leads (
				organization_id,
				pipeline_id,
				stage_id,
				property_id,
				interest_property_id,
				name,
				email,
				phone,
				source,
				source_detail,
				source_webhook_id,
				message,
				property_code,
				meta_campaign_id,
				meta_adset_id,
				meta_ad_id,
				meta_form_id,
				utm_source,
				utm_medium,
				utm_campaign,
				utm_term,
				utm_content,
				metadata,
				team_id,
				stage_entered_at,
				board_order_at,
				last_entry_at,
				intake_scope_key,
				origin_round_robin_id,
				renda_familiar,
				valor_interesse,
				cidade,
				uf,
				bairro,
				assigned_user_id,
				assigned_at
			)
			values (
				$1::uuid,
				$2::uuid,
				$3::uuid,
				$4::uuid,
				$4::uuid,
				$5,
				$6,
				$7,
				$23,
				$8,
				$9::uuid,
				$10,
				$11,
				$12,
				$13,
				$14,
				$15,
				$16,
				$17,
				$18,
				$19,
				$20,
				$21::jsonb,
				$22::uuid,
				case when $3::uuid is null then null else now() end,
				case when $3::uuid is null then null else now() end,
				now(),
				$24,
				$25::uuid,
				$26,
				coalesce($27::numeric, 0),
				$28,
				$29,
				$30,
				$31::uuid,
				case when $31::uuid is null then null else now() end
			)
			returning id::text
		`, webhook.OrganizationID, nullableString(pipelineID), nullableString(stageID), nullableString(propertyID), *name, nullableString(email), nullableString(phone), nullableString(sourceDetail), nullableString(options.SourceWebhookID), nullableString(message), nullableString(propertyCode), nullableString(campaignID), nullableString(adsetID), nullableString(adID), nullableString(formID), nullableString(utmSource), nullableString(utmMedium), nullableString(utmCampaign), nullableString(utmTerm), nullableString(utmContent), string(metadataJSON), nullableString(webhook.TargetTeamID), options.Source, intakeScopeKey, nullableString(intakeDestination.RoundRobinID), nullableString(extras.Income), nullableFloat(extras.InterestValue), nullableString(extras.City), nullableString(extras.State), nullableString(extras.Neighborhood), nullableString(fixedAssigneeID)).Scan(&leadID)
	}
	if err != nil {
		return IncomingLeadResult{}, err
	}

	if err := repo.insertLeadMeta(ctx, tx, webhook.OrganizationID, leadID, options.Provider, campaignID, campaignName, adsetID, adsetName, adID, adName, formID, payloadJSON); err != nil {
		return IncomingLeadResult{}, err
	}
	if err := repo.insertLeadTags(ctx, tx, webhook.OrganizationID, leadID, intakeDestination.TagIDs); err != nil {
		return IncomingLeadResult{}, err
	}
	if err := saveIntakeCustomFields(ctx, tx, webhook.OrganizationID, leadID, extras.CustomFields); err != nil {
		return IncomingLeadResult{}, err
	}
	leadEntryID, err := repo.insertWebhookLeadEntry(ctx, tx, webhook, options.Source, options.Provider, leadID, propertyID, sourceDetail, providerEventKey, campaignID, campaignName, adsetID, adsetName, adID, adName, formID, utmSource, utmMedium, utmCampaign, utmContent, utmTerm, occurredAt, payloadJSON, reentry)
	if err != nil {
		return IncomingLeadResult{}, err
	}
	distributionKey := webhookDistributionKey(webhook.ID, options.Provider, providerEventKey, leadEntryID)
	distributionSource := options.Source
	if _, err := distribution.Distribute(ctx, tx, distribution.Request{
		OrganizationID:     webhook.OrganizationID,
		LeadID:             leadID,
		IdempotencyKey:     distributionKey,
		RoundRobinID:       intakeDestination.RoundRobinID,
		RoundRobinResolved: intakeDestination.Resolved,
		PreserveAssignee:   distribution.PreserveAssigneeForIntake(reentry, intakeDestination),
		Source:             &distributionSource,
		OccurredAt:         occurredAt,
	}); err != nil {
		return IncomingLeadResult{}, err
	}
	if err := repo.insertWebhookActivity(ctx, tx, webhook, leadID, *name, options.Source, reentry, metadata); err != nil {
		return IncomingLeadResult{}, err
	}
	if options.IncrementWebhookStats {
		if err := repo.incrementWebhookStats(ctx, tx, webhook.ID); err != nil {
			return IncomingLeadResult{}, err
		}
	}
	if err := distribution.ValidatePersistedIntakeDestination(ctx, tx, webhook.OrganizationID, leadID); err != nil {
		return IncomingLeadResult{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return IncomingLeadResult{}, err
	}

	messageText := "Lead criado com sucesso"
	if reentry {
		messageText = "Reentrada registrada com sucesso"
	}
	return IncomingLeadResult{
		OK:             true,
		OrganizationID: webhook.OrganizationID,
		LeadID:         leadID,
		Reentry:        reentry,
		Message:        messageText,
	}, nil
}

func (repo Repository) findIncomingWebhookByToken(ctx context.Context, token string) (incomingWebhook, error) {
	var raw []byte
	err := repo.db.Pool().QueryRow(ctx, `
		select jsonb_build_object(
			'id', w.id::text,
			'organization_id', w.organization_id::text,
			'name', w.name,
			'target_pipeline_id', w.target_pipeline_id::text,
			'target_team_id', w.target_team_id::text,
			'target_stage_id', w.target_stage_id::text,
			'target_tag_ids', coalesce((
				select jsonb_agg(tag_id::text)
				from unnest(w.target_tag_ids) as tag_id
			), '[]'::jsonb),
			'target_property_id', w.target_property_id::text,
			'target_user_id', to_jsonb(w)->>'target_user_id',
			'field_mapping', w.field_mapping
		)
		from public.webhooks_integrations w
		join public.organizations organization
		  on organization.id = w.organization_id
		 and coalesce(organization.is_active, true) = true
		where w.api_token = $1
		  and w.type = 'incoming'
		  and w.is_active = true
		  and exists (
			select 1
			from public.organization_modules module
			where module.organization_id = w.organization_id
			  and lower(trim(module.module_name)) = 'webhooks'
			  and coalesce(module.is_enabled, false) = true
		  )
		  and (
			(lower(trim(organization.subscription_type)) = 'free'
			  and lower(trim(organization.subscription_status)) = 'active')
			or (lower(trim(organization.subscription_type)) = 'trial'
			  and lower(trim(organization.subscription_status)) = 'trial'
			  and organization.trial_ends_at > now())
			or (lower(trim(organization.subscription_type)) = 'paid' and (
			  lower(trim(organization.subscription_status)) = 'active'
			  or (lower(trim(organization.subscription_status)) in ('overdue', 'past_due')
			    and organization.billing_grace_until > now())
			))
		  )
		limit 1
	`, token).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return incomingWebhook{}, ErrInvalidToken
	}
	if err != nil {
		return incomingWebhook{}, err
	}

	var webhook incomingWebhook
	if err := json.Unmarshal(raw, &webhook); err != nil {
		return incomingWebhook{}, err
	}
	if webhook.FieldMapping == nil {
		webhook.FieldMapping = map[string]string{}
	}
	return webhook, nil
}

func (repo Repository) resolveWebhookDestination(ctx context.Context, tx pgx.Tx, webhook incomingWebhook) (*string, *string, error) {
	if webhook.TargetStageID != nil {
		var stageID string
		var pipelineID string
		err := tx.QueryRow(ctx, `
			select s.id::text, s.pipeline_id::text
			from public.stages s
			where s.organization_id = $1::uuid
			  and s.id = $2::uuid
			  and s.is_active = true
			limit 1
		`, webhook.OrganizationID, *webhook.TargetStageID).Scan(&stageID, &pipelineID)
		if err == nil {
			return &pipelineID, &stageID, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, err
		}
	}

	if webhook.TargetPipelineID != nil {
		var pipelineID string
		var stageID pgtype.Text
		err := tx.QueryRow(ctx, `
			select p.id::text, (
				select s.id::text
				from public.stages s
				where s.organization_id = p.organization_id
				  and s.pipeline_id = p.id
				  and s.is_active = true
				order by s.position asc, s.created_at asc
				limit 1
			)
			from public.pipelines p
			where p.organization_id = $1::uuid
			  and p.id = $2::uuid
			  and p.is_active = true
			limit 1
		`, webhook.OrganizationID, *webhook.TargetPipelineID).Scan(&pipelineID, &stageID)
		if err == nil {
			return &pipelineID, textPointer(stageID), nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return nil, nil, err
		}
	}

	var pipelineID pgtype.Text
	var stageID pgtype.Text
	err := tx.QueryRow(ctx, `
		select p.id::text, (
			select s.id::text
			from public.stages s
			where s.organization_id = p.organization_id
			  and s.pipeline_id = p.id
			  and s.is_active = true
			order by s.position asc, s.created_at asc
			limit 1
		)
		from public.pipelines p
		where p.organization_id = $1::uuid
		  and p.is_active = true
		order by p.is_default desc, p.position asc, p.created_at asc
		limit 1
	`, webhook.OrganizationID).Scan(&pipelineID, &stageID)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, nil
	}
	if err != nil {
		return nil, nil, err
	}
	return textPointer(pipelineID), textPointer(stageID), nil
}

func (repo Repository) findExistingLeadByPhone(ctx context.Context, tx pgx.Tx, organizationID string, phone *string, intakeScopeKey string) (string, error) {
	if digitsOnly(nullableString(phone)) == "" {
		return "", nil
	}
	var leadID string
	err := tx.QueryRow(ctx, `
		select id::text
		from public.leads
		where organization_id = $1::uuid
		  and intake_scope_key = $3
		  and phone is not null
		  and btrim(phone) <> ''
		  and normalize_phone(phone) is not null
		  and normalize_phone(phone) <> ''
		  and normalize_phone(phone) = normalize_phone($2)
		order by created_at asc, id asc
		limit 1
	`, organizationID, *phone, intakeScopeKey).Scan(&leadID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return leadID, err
}

func (repo Repository) findExistingLeadByPhoneLegacy(ctx context.Context, tx pgx.Tx, organizationID string, phone *string) (string, error) {
	if digitsOnly(nullableString(phone)) == "" {
		return "", nil
	}
	var leadID string
	err := tx.QueryRow(ctx, `
		select id::text
		from public.leads
		where organization_id = $1::uuid
		  and phone is not null
		  and btrim(phone) <> ''
		  and normalize_phone(phone) is not null
		  and normalize_phone(phone) <> ''
		  and normalize_phone(phone) = normalize_phone($2)
		order by created_at asc, id asc
		limit 1
	`, organizationID, *phone).Scan(&leadID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return leadID, err
}

func lockWebhookLeadIntakeIdentity(ctx context.Context, tx pgx.Tx, organizationID string, phone string, intakeScopeKey string, legacyIdentity bool) error {
	if legacyIdentity {
		_, err := tx.Exec(ctx, `
			select pg_advisory_xact_lock(
				hashtextextended($1 || ':legacy-global:' || normalize_phone($2), 0)
			)
		`, organizationID, phone)
		return err
	}
	_, err := tx.Exec(ctx, `
		select pg_advisory_xact_lock(
			hashtextextended($1 || ':' || $2 || ':' || normalize_phone($3), 0)
		)
	`, organizationID, intakeScopeKey, phone)
	return err
}

func legacyWebhookLeadPhoneUniquenessActive(ctx context.Context, tx pgx.Tx) (bool, error) {
	var active bool
	err := tx.QueryRow(ctx, `
		select to_regclass('public.leads_org_phone_unique') is not null
	`).Scan(&active)
	return active, err
}

func webhookLeadPhoneUniqueViolationConstraint(err error) string {
	var pgErr *pgconn.PgError
	if !errors.As(err, &pgErr) || pgErr.Code != "23505" {
		return ""
	}
	switch pgErr.ConstraintName {
	case "leads_org_phone_unique", "leads_org_scope_phone_unique":
		return pgErr.ConstraintName
	default:
		return ""
	}
}

func (repo Repository) insertLeadMeta(ctx context.Context, tx pgx.Tx, organizationID string, leadID string, provider string, campaignID *string, campaignName *string, adsetID *string, adsetName *string, adID *string, adName *string, formID *string, payload []byte) error {
	_, err := tx.Exec(ctx, `
		insert into public.lead_meta (
			organization_id,
			lead_id,
			platform,
			campaign_id,
			campaign_name,
			adset_id,
			adset_name,
			ad_id,
			ad_name,
			form_id,
			payload
		)
		values ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
		on conflict (lead_id) do update
		set platform = excluded.platform,
		    campaign_id = coalesce(excluded.campaign_id, public.lead_meta.campaign_id),
		    campaign_name = coalesce(excluded.campaign_name, public.lead_meta.campaign_name),
		    adset_id = coalesce(excluded.adset_id, public.lead_meta.adset_id),
		    adset_name = coalesce(excluded.adset_name, public.lead_meta.adset_name),
		    ad_id = coalesce(excluded.ad_id, public.lead_meta.ad_id),
		    ad_name = coalesce(excluded.ad_name, public.lead_meta.ad_name),
		    form_id = coalesce(excluded.form_id, public.lead_meta.form_id),
		    payload = excluded.payload,
		    updated_at = now()
	`, organizationID, leadID, provider, nullableString(campaignID), nullableString(campaignName), nullableString(adsetID), nullableString(adsetName), nullableString(adID), nullableString(adName), nullableString(formID), string(payload))
	return err
}

func (repo Repository) insertLeadTags(ctx context.Context, tx pgx.Tx, organizationID string, leadID string, tagIDs []string) error {
	for _, tagID := range tagIDs {
		normalizedTagID, ok := normalizeUUID(tagID)
		if !ok {
			continue
		}
		if _, err := tx.Exec(ctx, `
			insert into public.lead_tags (organization_id, lead_id, tag_id)
			select $1::uuid, $2::uuid, $3::uuid
			where exists (
				select 1
				from public.tags
				where organization_id = $1::uuid
				  and id = $3::uuid
			)
			on conflict do nothing
		`, organizationID, leadID, normalizedTagID); err != nil {
			return err
		}
	}
	return nil
}

func (repo Repository) insertWebhookLeadEntry(
	ctx context.Context,
	tx pgx.Tx,
	webhook incomingWebhook,
	source string,
	provider string,
	leadID string,
	propertyID *string,
	sourceDetail *string,
	providerEventID *string,
	campaignID *string,
	campaignName *string,
	adsetID *string,
	adsetName *string,
	adID *string,
	adName *string,
	formID *string,
	utmSource *string,
	utmMedium *string,
	utmCampaign *string,
	utmContent *string,
	utmTerm *string,
	occurredAt time.Time,
	payload []byte,
	reentry bool,
) (string, error) {
	entryType := "initial"
	if reentry {
		entryType = "reentry"
	}

	if !reentry {
		var eventID string
		err := tx.QueryRow(ctx, `
			update public.lead_entry_events
			set source = $20,
			    provider = $21,
			    provider_event_id = $3,
			    occurred_at = $4,
			    is_countable = true,
			    source_detail = coalesce($5, source_detail),
			    property_id = coalesce($6::uuid, property_id),
			    campaign_id = coalesce($7, campaign_id),
			    campaign_name = coalesce($8, campaign_name),
			    adset_id = coalesce($9, adset_id),
			    adset_name = coalesce($10, adset_name),
			    ad_id = coalesce($11, ad_id),
			    ad_name = coalesce($12, ad_name),
			    form_id = coalesce($13, form_id),
			    utm_source = coalesce($14, utm_source),
			    utm_medium = coalesce($15, utm_medium),
			    utm_campaign = coalesce($16, utm_campaign),
			    utm_content = coalesce($17, utm_content),
			    utm_term = coalesce($18, utm_term),
			    payload = $19::jsonb
			where id = (
				select initial.id
				from public.lead_entry_events initial
				where initial.organization_id = $1::uuid
				  and initial.lead_id = $2::uuid
				  and initial.entry_type = 'initial'
				order by initial.created_at, initial.id
				limit 1
			)
			returning id::text
		`, webhook.OrganizationID, leadID, nullableString(providerEventID), occurredAt, nullableString(sourceDetail), nullableString(propertyID), nullableString(campaignID), nullableString(campaignName), nullableString(adsetID), nullableString(adsetName), nullableString(adID), nullableString(adName), nullableString(formID), nullableString(utmSource), nullableString(utmMedium), nullableString(utmCampaign), nullableString(utmContent), nullableString(utmTerm), string(payload), source, provider).Scan(&eventID)
		if err == nil {
			return eventID, nil
		}
		if !errors.Is(err, pgx.ErrNoRows) {
			return "", err
		}
	}

	var eventID string
	err := tx.QueryRow(ctx, `
		insert into public.lead_entry_events (
			organization_id,
			lead_id,
			source,
			provider,
			provider_event_id,
			occurred_at,
			is_countable,
			source_detail,
			entry_type,
			property_id,
			campaign_id,
			campaign_name,
			adset_id,
			adset_name,
			ad_id,
			ad_name,
			form_id,
			utm_source,
			utm_medium,
			utm_campaign,
			utm_content,
			utm_term,
			payload
		)
		values (
			$1::uuid, $2::uuid, $21, $22, $3, $4, true, $5,
			$6, $7::uuid, $8, $9, $10, $11, $12, $13, $14,
			$15, $16, $17, $18, $19, $20::jsonb
		)
		on conflict (organization_id, provider, provider_event_id)
			where provider_event_id is not null and is_countable = true
		do nothing
		returning id::text
	`, webhook.OrganizationID, leadID, nullableString(providerEventID), occurredAt, nullableString(sourceDetail), entryType, nullableString(propertyID), nullableString(campaignID), nullableString(campaignName), nullableString(adsetID), nullableString(adsetName), nullableString(adID), nullableString(adName), nullableString(formID), nullableString(utmSource), nullableString(utmMedium), nullableString(utmCampaign), nullableString(utmContent), nullableString(utmTerm), string(payload), source, provider).Scan(&eventID)
	if errors.Is(err, pgx.ErrNoRows) && providerEventID != nil {
		return "", errors.New("lead ingress event was already processed")
	}
	return eventID, err
}

func webhookOccurredAt(payload map[string]any) time.Time {
	for _, key := range []string{"occurred_at", "occurredAt", "submitted_at", "submittedAt", "created_at", "createdAt", "timestamp"} {
		value := payloadText(payload[key])
		if value == nil {
			continue
		}
		if parsed, err := time.Parse(time.RFC3339, *value); err == nil {
			return parsed.UTC()
		}
		if unixValue, err := strconv.ParseInt(*value, 10, 64); err == nil {
			if len(*value) == 13 {
				unixValue /= 1000
			}
			if unixValue > 0 {
				return time.Unix(unixValue, 0).UTC()
			}
		}
	}
	return time.Now().UTC()
}

func (repo Repository) insertWebhookActivity(ctx context.Context, tx pgx.Tx, webhook incomingWebhook, leadID string, leadName string, source string, reentry bool, metadata map[string]any) error {
	activityType := "lead_created"
	content := fmt.Sprintf(`Lead "%s" foi criado por %s`, leadName, source)
	if reentry {
		activityType = "lead_reentry"
		content = fmt.Sprintf(`Lead "%s" retornou por %s`, leadName, source)
	}
	metadataJSON, _ := json.Marshal(metadata)
	_, err := tx.Exec(ctx, `
		insert into public.activities (
			organization_id,
			lead_id,
			user_id,
			type,
			content,
			metadata
		)
		values ($1::uuid, $2::uuid, null, $3, $4, $5::jsonb)
	`, webhook.OrganizationID, leadID, activityType, content, string(metadataJSON))
	return err
}

func (repo Repository) incrementWebhookStats(ctx context.Context, tx pgx.Tx, webhookID string) error {
	_, err := tx.Exec(ctx, `
		update public.webhooks_integrations
		set leads_received = coalesce(leads_received, 0) + 1,
		    last_lead_at = now(),
		    last_triggered_at = now(),
		    updated_at = now()
		where id = $1::uuid
	`, webhookID)
	return err
}

func generateToken() (string, error) {
	var bytes [32]byte
	if _, err := rand.Read(bytes[:]); err != nil {
		return "", err
	}
	return hex.EncodeToString(bytes[:]), nil
}

func normalizeUUID(value string) (string, bool) {
	return pgvalue.NormalizeUUID(value)
}

func cleanString(value *string) *string {
	if value == nil {
		return nil
	}
	cleaned := strings.TrimSpace(*value)
	if cleaned == "" {
		return nil
	}
	return &cleaned
}

func emptyMapIfNil(value map[string]string) map[string]string {
	if value == nil {
		return map[string]string{}
	}
	return value
}

func mappedPayloadString(webhook incomingWebhook, payload map[string]any, target string, keys ...string) *string {
	if sourceKey := strings.TrimSpace(webhook.FieldMapping[target]); sourceKey != "" {
		if value := payloadText(payload[sourceKey]); value != nil {
			return value
		}
	}
	return payloadString(payload, keys...)
}

func payloadString(payload map[string]any, keys ...string) *string {
	for _, key := range keys {
		if value := payloadText(payload[key]); value != nil {
			return value
		}
	}
	return nil
}

// webhookProviderEventKey enables durable retry idempotency only when the
// producer supplies an explicit event identity. Without one, two identical
// payloads may be two legitimate lead arrivals and must both be processed.
func webhookProviderEventKey(webhookID string, providerEventID *string) *string {
	if providerEventID == nil {
		return nil
	}
	identity := strings.TrimSpace(*providerEventID)
	if identity == "" {
		return nil
	}
	qualified := strings.TrimSpace(webhookID) + ":" + identity
	return &qualified
}

func webhookDistributionKey(webhookID string, provider string, providerEventKey *string, leadEntryID string) string {
	identity := strings.TrimSpace(leadEntryID)
	if providerEventKey != nil {
		identity = strings.TrimSpace(*providerEventKey)
	}
	digest := sha256.Sum256([]byte(strings.TrimSpace(webhookID) + ":" + identity))
	return strings.TrimSpace(provider) + ":" + hex.EncodeToString(digest[:])
}

func payloadText(value any) *string {
	switch typed := value.(type) {
	case nil:
		return nil
	case string:
		cleaned := strings.TrimSpace(typed)
		if cleaned == "" {
			return nil
		}
		return &cleaned
	case float64:
		cleaned := strings.TrimSpace(fmt.Sprint(typed))
		return &cleaned
	case bool:
		cleaned := fmt.Sprint(typed)
		return &cleaned
	default:
		return nil
	}
}

func validateIncomingLeadFields(
	name string,
	email *string,
	phone *string,
	message *string,
	propertyCode *string,
	sourceDetail *string,
	providerEventID *string,
	campaignID *string,
	campaignName *string,
	adsetID *string,
	adsetName *string,
	adID *string,
	adName *string,
	formID *string,
	utmSource *string,
	utmMedium *string,
	utmCampaign *string,
	utmContent *string,
	utmTerm *string,
) error {
	if utf8.RuneCountInString(name) < 2 || utf8.RuneCountInString(name) > 180 {
		return ErrInvalidInput
	}
	for _, field := range []struct {
		value *string
		max   int
	}{
		{message, 10_000},
		{propertyCode, 120},
		{sourceDetail, 500},
		{providerEventID, 512},
		{campaignID, 240},
		{campaignName, 500},
		{adsetID, 240},
		{adsetName, 500},
		{adID, 240},
		{adName, 500},
		{formID, 240},
		{utmSource, 500},
		{utmMedium, 500},
		{utmCampaign, 500},
		{utmContent, 500},
		{utmTerm, 500},
	} {
		if field.value != nil && utf8.RuneCountInString(*field.value) > field.max {
			return ErrInvalidInput
		}
	}
	if email != nil {
		if utf8.RuneCountInString(*email) > 320 {
			return ErrInvalidInput
		}
		address, err := mail.ParseAddress(*email)
		if err != nil || !strings.EqualFold(address.Address, *email) {
			return ErrInvalidInput
		}
	}
	if phone != nil {
		if utf8.RuneCountInString(*phone) > 32 {
			return ErrInvalidInput
		}
		digits := 0
		for _, character := range *phone {
			if character >= '0' && character <= '9' {
				digits++
			}
		}
		if digits < 10 || digits > 15 {
			return ErrInvalidInput
		}
	}
	return nil
}

var webhookTechnicalFields = map[string]struct{}{
	"name":                          {},
	"nome":                          {},
	"full name":                     {},
	"email":                         {},
	"e mail":                        {},
	"phone":                         {},
	"telefone":                      {},
	"whatsapp":                      {},
	"action":                        {},
	"form name":                     {},
	"formname":                      {},
	"form title":                    {},
	"form url":                      {},
	"source detail":                 {},
	"source page":                   {},
	"source":                        {},
	"source url":                    {},
	"shubid":                        {},
	"page url":                      {},
	"post id":                       {},
	"post title":                    {},
	"referrer":                      {},
	"referer":                       {},
	"remote ip":                     {},
	"user agent":                    {},
	"ip":                            {},
	"token":                         {},
	"webhook":                       {},
	"webhook id":                    {},
	"webhook name":                  {},
	"payload":                       {},
	"raw payload":                   {},
	"field data":                    {},
	"fielddata":                     {},
	"custom fields":                 {},
	"customfields":                  {},
	"fields":                        {},
	"form fields":                   {},
	"formfields":                    {},
	"form answers":                  {},
	"formanswers":                   {},
	"posted data":                   {},
	"posteddata":                    {},
	"raw fields":                    {},
	"rawfields":                     {},
	"all fields":                    {},
	"allfields":                     {},
	"entry":                         {},
	"entries":                       {},
	"data":                          {},
	"submitted at":                  {},
	"created at":                    {},
	"updated at":                    {},
	"timestamp":                     {},
	"date":                          {},
	"time":                          {},
	"nonce":                         {},
	"wpnonce":                       {},
	"wpcf7":                         {},
	"wpcf7 version":                 {},
	"wpcf7 locale":                  {},
	"wpcf7 unit tag":                {},
	"wpcf7 container post":          {},
	"wpcf7 posted data hash":        {},
	"elementor pro forms send form": {},
	"gclid":                         {},
	"fbclid":                        {},
	"campaign id":                   {},
	"campaignid":                    {},
	"campaign name":                 {},
	"campaignname":                  {},
	"adset id":                      {},
	"adsetid":                       {},
	"adset name":                    {},
	"adsetname":                     {},
	"ad id":                         {},
	"adid":                          {},
	"ad name":                       {},
	"adname":                        {},
	"form id":                       {},
	"formid":                        {},
	"leadgen id":                    {},
	"leadgenid":                     {},
	"enviado em":                    {},
}

var webhookContainerFields = map[string]struct{}{
	"field data":    {},
	"fielddata":     {},
	"custom fields": {},
	"customfields":  {},
	"fields":        {},
	"form fields":   {},
	"formfields":    {},
	"form answers":  {},
	"formanswers":   {},
	"posted data":   {},
	"posteddata":    {},
	"raw fields":    {},
	"rawfields":     {},
	"all fields":    {},
	"allfields":     {},
	"entry":         {},
	"entries":       {},
	"data":          {},
	"answers":       {},
	"questions":     {},
}

var webhookAnswerLabelKeys = []string{
	"label",
	"title",
	"question",
	"field_label",
	"fieldLabel",
	"name",
	"key",
	"id",
	"field_id",
	"fieldId",
}

var webhookAnswerValueKeys = []string{
	"value",
	"values",
	"raw_value",
	"rawValue",
	"answer",
	"answers",
	"text",
	"selected",
	"selected_value",
	"selectedValue",
	"display_value",
	"displayValue",
}

func webhookFormAnswers(payload map[string]any) []map[string]string {
	answers := make([]map[string]string, 0)
	seen := map[string]struct{}{}

	pushAnswer := func(question string, value any) {
		cleanQuestion := strings.TrimSpace(question)
		if cleanQuestion == "" || isWebhookTechnicalField(cleanQuestion) {
			return
		}
		answer := webhookAnswerText(value)
		if answer == nil {
			return
		}
		key := normalizeWebhookFieldKey(cleanQuestion) + ":" + *answer
		if _, ok := seen[key]; ok {
			return
		}
		seen[key] = struct{}{}
		answers = append(answers, map[string]string{
			"question": cleanQuestion,
			"answer":   *answer,
		})
	}

	var visitFieldContainer func(value any, fallbackQuestion string, depth int)
	visitFieldContainer = func(value any, fallbackQuestion string, depth int) {
		if depth > 5 || value == nil {
			return
		}
		switch typed := value.(type) {
		case []any:
			for _, item := range typed {
				visitFieldContainer(item, fallbackQuestion, depth+1)
			}
			return
		case map[string]any:
			if hasWebhookAnswerShape(typed) {
				question := webhookFieldQuestion(typed, fallbackQuestion)
				if question != "" {
					pushAnswer(question, webhookRecordValueByKeys(typed, webhookAnswerValueKeys))
				}
				return
			}
			for question, nestedValue := range typed {
				if nestedRecord, ok := nestedValue.(map[string]any); ok && hasWebhookAnswerShape(nestedRecord) {
					nestedQuestion := webhookFieldQuestion(nestedRecord, question)
					if nestedQuestion != "" {
						pushAnswer(nestedQuestion, webhookRecordValueByKeys(nestedRecord, webhookAnswerValueKeys))
					}
					continue
				}
				if isWebhookContainerField(question) {
					visitFieldContainer(nestedValue, question, depth+1)
					continue
				}
				switch nestedValue.(type) {
				case []any, map[string]any:
					visitFieldContainer(nestedValue, question, depth+1)
				default:
					pushAnswer(question, nestedValue)
				}
			}
		default:
			if fallbackQuestion != "" {
				pushAnswer(fallbackQuestion, value)
			}
		}
	}

	for question, value := range payload {
		if isWebhookContainerField(question) {
			visitFieldContainer(value, question, 0)
			continue
		}
		pushAnswer(question, value)
	}

	return answers
}

func webhookAnswerText(value any) *string {
	switch typed := value.(type) {
	case nil:
		return nil
	case string:
		cleaned := strings.TrimSpace(typed)
		if cleaned == "" {
			return nil
		}
		return &cleaned
	case float64:
		cleaned := strings.TrimSpace(fmt.Sprint(typed))
		return &cleaned
	case bool:
		if !typed {
			return nil
		}
		cleaned := fmt.Sprint(typed)
		return &cleaned
	case []any:
		parts := make([]string, 0, len(typed))
		for _, item := range typed {
			text := webhookAnswerText(item)
			if text != nil {
				parts = append(parts, *text)
			}
		}
		if len(parts) == 0 {
			return nil
		}
		joined := strings.Join(parts, ", ")
		return &joined
	case map[string]any:
		for _, key := range webhookAnswerValueKeys {
			if nested, ok := typed[key]; ok {
				if text := webhookAnswerText(nested); text != nil {
					return text
				}
			}
		}
	}
	return nil
}

func webhookRecordValueByKeys(record map[string]any, keys []string) any {
	for _, key := range keys {
		if value, ok := record[key]; ok {
			return value
		}
	}
	return nil
}

func webhookFieldQuestion(record map[string]any, fallback string) string {
	if value := webhookRecordValueByKeys(record, webhookAnswerLabelKeys); value != nil {
		if text := webhookAnswerText(value); text != nil {
			return *text
		}
	}
	return strings.TrimSpace(fallback)
}

func hasWebhookAnswerShape(record map[string]any) bool {
	for _, key := range webhookAnswerValueKeys {
		if _, ok := record[key]; ok {
			return true
		}
	}
	return false
}

func isWebhookContainerField(question string) bool {
	_, ok := webhookContainerFields[normalizeWebhookFieldKey(question)]
	return ok
}

func isWebhookTechnicalField(question string) bool {
	key := normalizeWebhookFieldKey(question)
	if key == "" {
		return true
	}
	if _, ok := webhookTechnicalFields[key]; ok {
		return true
	}
	return strings.HasPrefix(key, "utm ") || strings.HasPrefix(key, "utm") || strings.HasSuffix(key, " id") || strings.HasSuffix(key, "id")
}

func normalizeWebhookFieldKey(value string) string {
	replacer := strings.NewReplacer("_", " ", "-", " ")
	return strings.Join(strings.Fields(strings.ToLower(replacer.Replace(strings.TrimSpace(value)))), " ")
}

func resolveWebhookPropertyID(webhook incomingWebhook, payload map[string]any) *string {
	fieldMappingPropertyID := cleanString(valuePointer(webhook.FieldMapping["interest_property_id"]))
	for _, candidate := range []*string{
		payloadString(payload, "property_id", "propertyId", "interest_property_id", "interestPropertyId"),
		webhook.TargetPropertyID,
		fieldMappingPropertyID,
	} {
		if candidate == nil {
			continue
		}
		if value, ok := normalizeUUID(*candidate); ok {
			return &value
		}
	}
	return nil
}

func valuePointer(value string) *string {
	return &value
}

func nullableString(value *string) any {
	return pgvalue.NullableStringPointer(value)
}

func textPointer(value pgtype.Text) *string {
	return pgvalue.TextPointer(value)
}

func digitsOnly(value any) string {
	raw, ok := value.(string)
	if !ok {
		return ""
	}
	var builder strings.Builder
	for _, char := range raw {
		if char >= '0' && char <= '9' {
			builder.WriteRune(char)
		}
	}
	return builder.String()
}
