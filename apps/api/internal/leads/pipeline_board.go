package leads

import (
	"context"
	"encoding/json"
	"fmt"
	"sort"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgtype"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/searchtext"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type leadAttributionFilter struct {
	Page         string
	Campaign     string
	Campaigns    []string
	AdSet        string
	Ad           string
	OccurredFrom any
	OccurredTo   any
	DateCast     string
}

func normalizedLeadAttributionValue(value string) string {
	value = strings.TrimSpace(value)
	if value == "" || value == "all" {
		return ""
	}
	return value
}

func normalizedLeadAttributionValues(primary string, additional []string) []string {
	values := make([]string, 0, len(additional)+1)
	seen := make(map[string]struct{}, len(additional)+1)
	for _, raw := range append([]string{primary}, additional...) {
		value := strings.TrimSpace(raw)
		if value == "" || value == "all" {
			continue
		}
		if _, exists := seen[value]; exists {
			continue
		}
		seen[value] = struct{}{}
		values = append(values, value)
	}
	return values
}

// addLeadAttributionFilterCondition keeps one CRM contact per person while
// matching the exact historical entry that carried the selected attribution.
// The current lead/lead_meta projection remains as a compatibility fallback for
// old rows that predate entry-event enrichment.
func addLeadAttributionFilterCondition(args *[]any, conditions *[]string, leadAlias string, metaAlias string, filter leadAttributionFilter) bool {
	filter.Page = normalizedLeadAttributionValue(filter.Page)
	filter.Campaigns = normalizedLeadAttributionValues(filter.Campaign, filter.Campaigns)
	filter.AdSet = normalizedLeadAttributionValue(filter.AdSet)
	filter.Ad = normalizedLeadAttributionValue(filter.Ad)
	if filter.Page == "" && len(filter.Campaigns) == 0 && filter.AdSet == "" && filter.Ad == "" {
		return false
	}

	eventConditions := []string{
		"entry.organization_id = $1::uuid",
		fmt.Sprintf("entry.lead_id = %s.id", leadAlias),
		"entry.is_countable = true",
	}
	legacyConditions := []string{}
	atomicLegacyMetaConditions := []string{}
	atomicLegacyLeadConditions := []string{}

	addValues := func(values []string, eventColumns []string, leadColumns []string, metaColumns []string) {
		if len(values) == 0 || (len(values) == 1 && values[0] == "") {
			return
		}
		var argument any = values[0]
		if len(values) > 1 {
			argument = values
		}
		*args = append(*args, argument)
		index := len(*args)
		comparison := fmt.Sprintf("= $%d", index)
		if len(values) > 1 {
			comparison = fmt.Sprintf("= any($%d::text[])", index)
		}

		eventMatches := make([]string, 0, len(eventColumns))
		for _, column := range eventColumns {
			eventMatches = append(eventMatches, fmt.Sprintf("entry.%s %s", column, comparison))
		}
		eventConditions = append(eventConditions, "("+strings.Join(eventMatches, " or ")+")")

		metaMatches := make([]string, 0, len(metaColumns))
		for _, column := range metaColumns {
			metaMatches = append(metaMatches, fmt.Sprintf("%s.%s %s", metaAlias, column, comparison))
		}
		atomicLegacyMetaConditions = append(atomicLegacyMetaConditions, "("+strings.Join(metaMatches, " or ")+")")
		legacyMatches := make([]string, 0, len(leadColumns))
		for _, column := range leadColumns {
			legacyMatches = append(legacyMatches, fmt.Sprintf("%s.%s %s", leadAlias, column, comparison))
		}
		if len(legacyMatches) > 0 {
			atomicLegacyLeadConditions = append(atomicLegacyLeadConditions, "("+strings.Join(legacyMatches, " or ")+")")
		}
	}

	addValues([]string{filter.Page},
		[]string{"page_id"},
		nil,
		[]string{"page_id"},
	)
	addValues(filter.Campaigns,
		[]string{"campaign_id", "campaign_name", "utm_campaign"},
		[]string{"meta_campaign_id", "utm_campaign"},
		[]string{"campaign_id", "campaign_name"},
	)
	addValues([]string{filter.AdSet},
		[]string{"adset_id", "adset_name"},
		[]string{"meta_adset_id"},
		[]string{"adset_id", "adset_name"},
	)
	addValues([]string{filter.Ad},
		[]string{"ad_id", "ad_name"},
		[]string{"meta_ad_id"},
		[]string{"ad_id", "ad_name"},
	)
	// Keep each legacy projection atomic too: a first-touch campaign on leads
	// must never combine with a later ad set on lead_meta after a reentry.
	legacyMeta := fmt.Sprintf(`exists (
			select 1
			from public.lead_meta %s
			where %s.organization_id = $1::uuid
			  and %s.lead_id = %s.id
			  and %s
		)`, metaAlias, metaAlias, metaAlias, leadAlias, strings.Join(atomicLegacyMetaConditions, " and "))
	if filter.Page == "" && len(atomicLegacyLeadConditions) > 0 {
		legacyConditions = append(legacyConditions, "("+legacyMeta+" or ("+strings.Join(atomicLegacyLeadConditions, " and ")+"))")
	} else {
		legacyConditions = append(legacyConditions, legacyMeta)
	}

	addDate := func(value any, operator string) {
		if value == nil {
			return
		}
		*args = append(*args, value)
		index := len(*args)
		placeholder := fmt.Sprintf("$%d%s", index, filter.DateCast)
		eventConditions = append(eventConditions, "entry.occurred_at "+operator+" "+placeholder)
		legacyConditions = append(legacyConditions, leadAlias+".created_at "+operator+" "+placeholder)
	}
	addDate(filter.OccurredFrom, ">=")
	addDate(filter.OccurredTo, "<=")

	*conditions = append(*conditions, fmt.Sprintf(`(
		exists (
			select 1
			from public.lead_entry_events entry
			where %s
		)
		or (%s)
	)`, strings.Join(eventConditions, " and "), strings.Join(legacyConditions, " and ")))
	return true
}

func (repo Repository) GetPipelineBoard(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) ([]PipelineBoardStage, error) {
	stages, err := repo.readPipelineBoardSnapshot(ctx, repo.db.Pool(), tenantContext, filter)
	if err != nil {
		return nil, err
	}

	allLeads := []*PipelineBoardLead{}
	for index := range stages {
		for leadIndex := range stages[index].Leads {
			allLeads = append(allLeads, &stages[index].Leads[leadIndex])
		}
	}

	// Enrichments and avatar signing intentionally run after releasing the read
	// snapshot; only the stage/card/count/value projection shares that snapshot.
	if err := repo.attachPipelineBoardLeadEnrichments(ctx, tenantContext, allLeads); err != nil {
		return nil, err
	}

	return stages, nil
}

func (repo Repository) ListPipelineStageLeads(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) (PipelineStageLeadsResponse, error) {
	stageID, ok := normalizeUUID(filter.StageID)
	if !ok {
		return PipelineStageLeadsResponse{}, ErrInvalidInput
	}
	filter.StageID = stageID

	if strings.TrimSpace(filter.PipelineID) == "" {
		return PipelineStageLeadsResponse{}, ErrInvalidInput
	}
	pipelineID, ok := normalizeUUID(filter.PipelineID)
	if !ok {
		return PipelineStageLeadsResponse{}, ErrInvalidInput
	}
	filter.PipelineID = pipelineID

	page, err := readPipelineStagePageWithQueryer(ctx, repo.db.Pool(), tenantContext, filter)
	if err != nil {
		return PipelineStageLeadsResponse{}, err
	}

	leadPointers := make([]*PipelineBoardLead, 0, len(page.Leads))
	for index := range page.Leads {
		leadPointers = append(leadPointers, &page.Leads[index])
	}
	if err := repo.attachPipelineBoardLeadEnrichments(ctx, tenantContext, leadPointers); err != nil {
		return PipelineStageLeadsResponse{}, err
	}

	return page, nil
}

func (repo Repository) CountPipelineStageLeads(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) (map[string]int64, error) {
	if strings.TrimSpace(filter.PipelineID) == "" || len(filter.StageIDs) == 0 {
		return map[string]int64{}, nil
	}

	pipelineID, ok := normalizeUUID(filter.PipelineID)
	if !ok {
		return nil, ErrInvalidInput
	}
	filter.PipelineID = pipelineID

	normalizedStageIDs := make([]string, 0, len(filter.StageIDs))
	for _, stageID := range filter.StageIDs {
		normalized, ok := normalizeUUID(stageID)
		if !ok {
			continue
		}
		normalizedStageIDs = appendUniqueString(normalizedStageIDs, normalized)
	}
	filter.StageIDs = normalizedStageIDs
	if len(filter.StageIDs) == 0 {
		return map[string]int64{}, nil
	}

	where, args, err := buildPipelineLeadWhere(tenantContext, filter)
	if err != nil {
		return nil, err
	}

	rows, err := repo.db.Pool().Query(ctx, `
		select l.stage_id::text, count(*)::bigint
		from public.leads l
		where `+strings.Join(where, " and ")+`
		group by l.stage_id
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	counts := map[string]int64{}
	for _, stageID := range filter.StageIDs {
		counts[stageID] = 0
	}
	for rows.Next() {
		var stageID string
		var count int64
		if err := rows.Scan(&stageID, &count); err != nil {
			return nil, err
		}
		counts[stageID] = count
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return counts, nil
}

func (repo Repository) ListLeadMetaFilters(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) (LeadMetaFilters, error) {
	where, args, err := buildPipelineLeadWhere(tenantContext, filter)
	if err != nil {
		return LeadMetaFilters{}, err
	}
	selectedPageID := normalizedLeadAttributionValue(filter.FilterPage)
	attributionArgs := append([]any{}, args...)
	attributionArgs = append(attributionArgs, selectedPageID)
	selectedPageIndex := len(attributionArgs)

	rows, err := repo.db.Pool().Query(ctx, `
		with visible_leads as (
			select
				l.id,
				l.organization_id,
				l.utm_campaign,
				l.meta_campaign_id,
				l.meta_adset_id,
				l.meta_ad_id
			from public.leads l
			where `+strings.Join(where, " and ")+`
		)
		select distinct
			case
				when coalesce(nullif(btrim(raw_attribution.campaign_id), ''), nullif(btrim(raw_attribution.campaign_name), '')) is not null
				then coalesce(
					nullif(btrim(raw_attribution.campaign_name), ''),
					nullif(btrim(marketing_attribution.campaign_name), ''),
					nullif(btrim(mci.campaign_name), ''),
					nullif(btrim(raw_attribution.campaign_id), '')
				)
			end,
			nullif(btrim(raw_attribution.campaign_id), ''),
			case
				when coalesce(nullif(btrim(raw_attribution.adset_id), ''), nullif(btrim(raw_attribution.adset_name), '')) is not null
				then coalesce(
					nullif(btrim(raw_attribution.adset_name), ''),
					nullif(btrim(marketing_attribution.adset_name), ''),
					nullif(btrim(raw_attribution.adset_id), '')
				)
			end,
			nullif(btrim(raw_attribution.adset_id), ''),
			case
				when coalesce(nullif(btrim(raw_attribution.ad_id), ''), nullif(btrim(raw_attribution.ad_name), '')) is not null
				then coalesce(
					nullif(btrim(raw_attribution.ad_name), ''),
					nullif(btrim(marketing_attribution.ad_name), ''),
					nullif(btrim(raw_attribution.ad_id), '')
				)
			end,
			nullif(btrim(raw_attribution.ad_id), '')
		from visible_leads l
		left join lateral (
			select
				coalesce(nullif(btrim(entry.campaign_name), ''), nullif(btrim(entry.utm_campaign), '')) as campaign_name,
				entry.campaign_id,
				entry.adset_name,
				entry.adset_id,
				entry.ad_name,
				entry.ad_id
			from public.lead_entry_events entry
			where entry.organization_id = l.organization_id
			  and entry.lead_id = l.id
			  and entry.is_countable = true
			  and ($`+fmt.Sprint(selectedPageIndex)+` = '' or entry.page_id = $`+fmt.Sprint(selectedPageIndex)+`)
			union all
			select
				coalesce(
					nullif(btrim(meta.campaign_name), ''),
					nullif(btrim(meta.raw_payload->>'campaign_name'), ''),
					nullif(btrim(meta.raw_payload->>'campaignName'), ''),
					nullif(btrim(meta.raw_payload#>>'{campaign,name}'), ''),
					nullif(btrim(meta.payload->>'campaign_name'), ''),
					nullif(btrim(meta.payload->>'campaignName'), ''),
					nullif(btrim(meta.payload#>>'{campaign,name}'), '')
				),
				meta.campaign_id,
				meta.adset_name,
				meta.adset_id,
				meta.ad_name,
				meta.ad_id
			from public.lead_meta meta
			where meta.organization_id = l.organization_id
			  and meta.lead_id = l.id
			  and ($`+fmt.Sprint(selectedPageIndex)+` = '' or meta.page_id = $`+fmt.Sprint(selectedPageIndex)+`)
			union all
			select
				l.utm_campaign,
				l.meta_campaign_id,
				null::text,
				l.meta_adset_id,
				null::text,
				l.meta_ad_id
			where $`+fmt.Sprint(selectedPageIndex)+` = ''
		) raw_attribution on true
		left join lateral (
			select
				performance.campaign_name,
				performance.adset_name,
				performance.ad_name
			from public.marketing_performance_daily performance
			where performance.organization_id = l.organization_id
			  and performance.provider = 'meta'
			  and (
				(nullif(btrim(raw_attribution.ad_id), '') is not null and performance.ad_id = nullif(btrim(raw_attribution.ad_id), ''))
				or (
					nullif(btrim(raw_attribution.ad_id), '') is null
					and nullif(btrim(raw_attribution.adset_id), '') is not null
					and performance.adset_id = nullif(btrim(raw_attribution.adset_id), '')
				)
				or (
					nullif(btrim(raw_attribution.ad_id), '') is null
					and nullif(btrim(raw_attribution.adset_id), '') is null
					and nullif(btrim(raw_attribution.campaign_id), '') is not null
					and performance.campaign_id = nullif(btrim(raw_attribution.campaign_id), '')
				)
			  )
			  and (
				nullif(btrim(raw_attribution.campaign_id), '') is null
				or performance.campaign_id = nullif(btrim(raw_attribution.campaign_id), '')
			  )
			  and (
				nullif(btrim(raw_attribution.adset_id), '') is null
				or performance.adset_id = nullif(btrim(raw_attribution.adset_id), '')
			  )
			order by performance.metric_date desc, performance.fetched_at desc
			limit 1
		) marketing_attribution on true
		left join lateral (
			select max(nullif(btrim(mi.campaign_name), '')) as campaign_name
			from public.meta_campaign_insights mi
			where mi.organization_id = l.organization_id
			  and mi.campaign_id = nullif(btrim(raw_attribution.campaign_id), '')
		) mci on true
	`, attributionArgs...)
	if err != nil {
		return LeadMetaFilters{}, err
	}
	defer rows.Close()

	filters := LeadMetaFilters{
		Pages:     []LeadMetaPageOption{},
		Campaigns: []LeadMetaCampaignOption{},
		Adsets:    []LeadMetaAdsetOption{},
		Ads:       []LeadMetaAdOption{},
		Sources:   []string{},
	}
	campaigns := map[string]LeadMetaCampaignOption{}
	adsets := map[string]LeadMetaAdsetOption{}
	ads := map[string]LeadMetaAdOption{}

	for rows.Next() {
		var campaignName, campaignID, adsetName, adsetID, adName, adID pgtype.Text
		if err := rows.Scan(&campaignName, &campaignID, &adsetName, &adsetID, &adName, &adID); err != nil {
			return LeadMetaFilters{}, err
		}

		collectLeadMetaFilterOptions(
			campaigns,
			adsets,
			ads,
			textValue(campaignName),
			textValue(campaignID),
			textValue(adsetName),
			textValue(adsetID),
			textValue(adName),
			textValue(adID),
		)
	}
	if err := rows.Err(); err != nil {
		return LeadMetaFilters{}, err
	}
	rows.Close()
	filters.Pages, err = repo.listLeadMetaPageOptions(ctx, tenantContext, filter)
	if err != nil {
		return LeadMetaFilters{}, err
	}

	sourceArgs := append([]any{}, args...)
	sourceArgs = append(sourceArgs, maxPipelineBoardSources)
	sourceLimitIndex := len(sourceArgs)
	sourceRows, err := repo.db.Pool().Query(ctx, `
		with visible_leads as (
			select l.source
			from public.leads l
			where `+strings.Join(where, " and ")+`
		)
		select distinct nullif(btrim(l.source), '') as source
		from visible_leads l
		where nullif(btrim(l.source), '') is not null
		order by source
		limit $`+fmt.Sprint(sourceLimitIndex)+`
	`, sourceArgs...)
	if err != nil {
		return LeadMetaFilters{}, err
	}
	defer sourceRows.Close()
	for sourceRows.Next() {
		var source string
		if err := sourceRows.Scan(&source); err != nil {
			return LeadMetaFilters{}, err
		}
		filters.Sources = append(filters.Sources, source)
	}
	if err := sourceRows.Err(); err != nil {
		return LeadMetaFilters{}, err
	}

	for _, item := range campaigns {
		filters.Campaigns = append(filters.Campaigns, item)
	}
	for _, item := range adsets {
		filters.Adsets = append(filters.Adsets, item)
	}
	for _, item := range ads {
		filters.Ads = append(filters.Ads, item)
	}
	sortLeadMetaOptions(&filters)

	return filters, nil
}

func (repo Repository) listLeadMetaPageOptions(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) ([]LeadMetaPageOption, error) {
	pageFilter := filter
	pageFilter.FilterPage = ""
	where, args, err := buildPipelineLeadWhere(tenantContext, pageFilter)
	if err != nil {
		return nil, err
	}

	rows, err := repo.db.Pool().Query(ctx, `
		with visible_leads as (
			select l.id, l.organization_id
			from public.leads l
			where `+strings.Join(where, " and ")+`
		)
		select distinct
			coalesce(
				nullif(btrim(page_catalog.page_name), ''),
				nullif(btrim(raw_page.page_name), ''),
				nullif(btrim(raw_page.page_id), '')
			) as page_name,
			nullif(btrim(raw_page.page_id), '') as page_id
		from visible_leads l
		join lateral (
			select entry.page_name, entry.page_id
			from public.lead_entry_events entry
			where entry.organization_id = l.organization_id
			  and entry.lead_id = l.id
			  and entry.is_countable = true
			union all
			select
				coalesce(
					nullif(btrim(meta.raw_payload->>'page_name'), ''),
					nullif(btrim(meta.raw_payload->>'pageName'), ''),
					nullif(btrim(meta.raw_payload#>>'{page,name}'), ''),
					nullif(btrim(meta.payload->>'page_name'), ''),
					nullif(btrim(meta.payload->>'pageName'), ''),
					nullif(btrim(meta.payload#>>'{page,name}'), '')
				),
				meta.page_id
			from public.lead_meta meta
			where meta.organization_id = l.organization_id
			  and meta.lead_id = l.id
		) raw_page on nullif(btrim(raw_page.page_id), '') is not null
		left join lateral (
			select max(nullif(btrim(integration.page_name), '')) as page_name
			from public.meta_integrations integration
			where integration.organization_id = l.organization_id
			  and integration.page_id = nullif(btrim(raw_page.page_id), '')
		) page_catalog on true
		order by page_name, page_id
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	pages := map[string]LeadMetaPageOption{}
	for rows.Next() {
		var pageName, pageID pgtype.Text
		if err := rows.Scan(&pageName, &pageID); err != nil {
			return nil, err
		}
		collectLeadMetaPageOption(pages, textValue(pageName), textValue(pageID))
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	result := make([]LeadMetaPageOption, 0, len(pages))
	for _, page := range pages {
		result = append(result, page)
	}
	sort.Slice(result, func(i, j int) bool {
		leftName := strings.ToLower(result[i].Name)
		rightName := strings.ToLower(result[j].Name)
		if leftName != rightName {
			return leftName < rightName
		}
		return result[i].ID < result[j].ID
	})
	return result, nil
}

func collectLeadMetaPageOption(pages map[string]LeadMetaPageOption, pageName string, pageID string) {
	pageID = firstNonEmpty(pageID)
	if pageID == "" {
		return
	}
	pageName = firstNonEmpty(pageName, pageID)
	pages[pageID] = LeadMetaPageOption{ID: pageID, Name: pageName}
}

func collectLeadMetaFilterOptions(
	campaigns map[string]LeadMetaCampaignOption,
	adsets map[string]LeadMetaAdsetOption,
	ads map[string]LeadMetaAdOption,
	campaignName string,
	campaignID string,
	adsetName string,
	adsetID string,
	adName string,
	adID string,
) {
	campaignName = firstNonEmpty(campaignName)
	campaignKey := firstNonEmpty(campaignID, campaignName)
	campaignReady := campaignKey != "" && campaignName != ""
	if campaignReady {
		campaigns[campaignKey] = LeadMetaCampaignOption{ID: campaignKey, Name: campaignName}
	}

	adsetName = firstNonEmpty(adsetName)
	adsetKey := firstNonEmpty(adsetID, adsetName)
	adsetReady := campaignReady && adsetKey != "" && adsetName != ""
	if adsetReady {
		adsets[leadMetaFilterTupleKey(campaignKey, adsetKey)] = LeadMetaAdsetOption{
			ID:         adsetKey,
			Name:       adsetName,
			CampaignID: campaignKey,
		}
	}

	adName = firstNonEmpty(adName)
	adKey := firstNonEmpty(adID, adName)
	if adsetReady && adKey != "" && adName != "" {
		ads[leadMetaFilterTupleKey(campaignKey, adsetKey, adKey)] = LeadMetaAdOption{
			ID:         adKey,
			Name:       adName,
			AdsetID:    adsetKey,
			CampaignID: campaignKey,
		}
	}
}

func leadMetaFilterTupleKey(values ...string) string {
	// JSON preserves tuple boundaries even for legacy names containing hyphens,
	// quotes, commas or control characters. Marshaling strings cannot fail.
	encoded, _ := json.Marshal(values)
	return string(encoded)
}

func (repo Repository) resolvePipelineBoardPipelineID(ctx context.Context, tenantContext tenant.Context, pipelineID string) (string, error) {
	return resolvePipelineBoardPipelineIDWithQueryer(ctx, repo.db.Pool(), tenantContext, pipelineID)
}

func resolvePipelineBoardPipelineIDWithQueryer(ctx context.Context, queryer pipelineBoardReadQueryer, tenantContext tenant.Context, pipelineID string) (string, error) {
	if strings.TrimSpace(pipelineID) != "" {
		normalized, ok := normalizeUUID(pipelineID)
		if !ok {
			return "", ErrInvalidInput
		}

		var id string
		err := queryer.QueryRow(ctx, `
			select id::text
			from public.pipelines
			where id = $1::uuid
			  and organization_id = $2::uuid
			limit 1
		`, normalized, tenantContext.OrganizationID).Scan(&id)
		if err == nil {
			return id, nil
		}
		if err == pgx.ErrNoRows {
			return "", ErrInvalidReference
		}
		return "", err
	}

	var id string
	err := queryer.QueryRow(ctx, `
		select id::text
		from public.pipelines
		where organization_id = $1::uuid
		  and is_default = true
		order by position asc, created_at asc
		limit 1
	`, tenantContext.OrganizationID).Scan(&id)
	if err == nil {
		return id, nil
	}
	if err != pgx.ErrNoRows {
		return "", err
	}

	err = queryer.QueryRow(ctx, `
		select id::text
		from public.pipelines
		where organization_id = $1::uuid
		order by position asc, created_at asc
		limit 1
	`, tenantContext.OrganizationID).Scan(&id)
	if err == pgx.ErrNoRows {
		return "", nil
	}
	if err != nil {
		return "", err
	}

	return id, nil
}

func (repo Repository) listPipelineBoardStages(ctx context.Context, tenantContext tenant.Context, pipelineID string) ([]PipelineBoardStage, error) {
	return listPipelineBoardStagesWithQueryer(ctx, repo.db.Pool(), tenantContext, pipelineID)
}

const pipelineBoardStageFields = `
	s.id::text,
	s.organization_id::text,
	s.pipeline_id::text,
	s.name,
	s.color,
	s.stage_key,
	s.position,
	s.is_won,
	s.is_lost,
	coalesce((to_jsonb(s)->>'is_qualified')::boolean, false),
	s.sla_hours,
	s.is_active,
	s.created_at,
	s.updated_at`

func listPipelineBoardStagesWithQueryer(ctx context.Context, queryer pipelineBoardReadQueryer, tenantContext tenant.Context, pipelineID string) ([]PipelineBoardStage, error) {
	rows, err := queryer.Query(ctx, `
		select `+pipelineBoardStageFields+`
		from public.stages as s
		where s.organization_id = $1::uuid
		  and s.pipeline_id = $2::uuid
		  and s.is_active = true
		order by position asc, created_at asc
	`, tenantContext.OrganizationID, pipelineID)
	if err != nil {
		return nil, err
	}
	return scanPipelineBoardStages(rows)
}

func scanPipelineBoardStages(rows pgx.Rows) ([]PipelineBoardStage, error) {
	defer rows.Close()

	stages := []PipelineBoardStage{}
	for rows.Next() {
		var stage PipelineBoardStage
		var color, stageKey pgtype.Text
		var slaHours pgtype.Int4
		if err := rows.Scan(
			&stage.ID,
			&stage.OrganizationID,
			&stage.PipelineID,
			&stage.Name,
			&color,
			&stageKey,
			&stage.Position,
			&stage.IsWon,
			&stage.IsLost,
			&stage.IsQualified,
			&slaHours,
			&stage.IsActive,
			&stage.CreatedAt,
			&stage.UpdatedAt,
		); err != nil {
			return nil, err
		}
		stage.Color = pipelineTextPtr(color)
		stage.StageKey = pipelineTextPtr(stageKey)
		stage.SLAHours = pipelineIntPtr(slaHours)
		stage.Leads = []PipelineBoardLead{}
		stages = append(stages, stage)
	}

	return stages, rows.Err()
}

func (repo Repository) listPipelineBoardLeads(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) ([]PipelineBoardLead, error) {
	return listPipelineBoardLeadsWithQueryer(ctx, repo.db.Pool(), tenantContext, filter)
}

func listPipelineBoardLeadsWithQueryer(ctx context.Context, queryer pipelineBoardReadQueryer, tenantContext tenant.Context, filter PipelineBoardFilter) ([]PipelineBoardLead, error) {
	where, args, err := buildPipelineLeadWhere(tenantContext, filter)
	if err != nil {
		return nil, err
	}
	args, propertyVisibility := appendCanonicalPropertyVisibility(args, tenantContext, "visible_property")
	boardSortExpression := pipelineBoardSortExpression("l")

	paginationSQL := ""
	if filter.CursorBefore != nil {
		args = append(args, *filter.CursorBefore, filter.CursorBeforeID)
		cursorBeforeIndex := len(args) - 1
		cursorBeforeIDIndex := len(args)
		where = append(where, fmt.Sprintf(
			"("+boardSortExpression+", l.id) < ($%d::timestamptz, $%d::uuid)",
			cursorBeforeIndex,
			cursorBeforeIDIndex,
		))
	}
	args = append(args, filter.Limit)
	limitIndex := len(args)
	if filter.CursorBefore == nil {
		args = append(args, filter.Offset)
		paginationSQL = " offset $" + fmt.Sprint(len(args))
	}

	rows, err := queryer.Query(ctx, `
		select
			`+pipelineBoardLeadSelectFields(propertyVisibility)+`
		from public.leads l
		where `+strings.Join(where, " and ")+`
		order by `+boardSortExpression+` desc, l.id desc
		limit $`+fmt.Sprint(limitIndex)+paginationSQL+`
	`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	leads := make([]PipelineBoardLead, 0, filter.Limit)
	for rows.Next() {
		lead, _, err := scanPipelineBoardLead(rows, false)
		if err != nil {
			return nil, err
		}
		leads = append(leads, withPipelineLeadOperationCapability(tenantContext, lead))
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}

	return leads, nil
}

func (repo Repository) listInitialPipelineBoardLeadsByStage(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) (map[string][]PipelineBoardLead, error) {
	return listInitialPipelineBoardLeadsByStageWithQueryer(ctx, repo.db.Pool(), tenantContext, filter)
}

func listInitialPipelineBoardLeadsByStageWithQueryer(ctx context.Context, queryer pipelineBoardReadQueryer, tenantContext tenant.Context, filter PipelineBoardFilter) (map[string][]PipelineBoardLead, error) {
	query, args, err := listInitialPipelineBoardLeadsByStageQuery(tenantContext, filter)
	if err != nil {
		return nil, err
	}
	if query == "" {
		return scanInitialPipelineBoardLeadsByStage(nil, tenantContext, filter.StageIDs)
	}
	rows, err := queryer.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	return scanInitialPipelineBoardLeadsByStage(rows, tenantContext, filter.StageIDs)
}

func scanInitialPipelineBoardLeadsByStage(rows pgx.Rows, tenantContext tenant.Context, stageIDs []string) (map[string][]PipelineBoardLead, error) {
	leadsByStage := map[string][]PipelineBoardLead{}
	for _, stageID := range stageIDs {
		leadsByStage[stageID] = []PipelineBoardLead{}
	}
	if rows == nil {
		return leadsByStage, nil
	}
	defer rows.Close()
	for rows.Next() {
		lead, _, err := scanPipelineBoardLead(rows, false)
		if err != nil {
			return nil, err
		}
		if lead.StageID == nil || *lead.StageID == "" {
			continue
		}
		stageID := *lead.StageID
		leadsByStage[stageID] = append(leadsByStage[stageID], withPipelineLeadOperationCapability(tenantContext, lead))
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return leadsByStage, nil
}

func listInitialPipelineBoardLeadsByStageQuery(tenantContext tenant.Context, filter PipelineBoardFilter) (string, []any, error) {
	if strings.TrimSpace(filter.PipelineID) == "" || len(filter.StageIDs) == 0 {
		return "", nil, nil
	}

	limit := filter.Limit
	if limit <= 0 {
		limit = defaultPipelineBoardLimit
	}
	where, args, err := buildPipelineLeadWhere(tenantContext, filter)
	if err != nil {
		return "", nil, err
	}
	args, propertyVisibility := appendCanonicalPropertyVisibility(args, tenantContext, "visible_property")

	requestedStageValues := make([]string, 0, len(filter.StageIDs))
	for _, rawStageID := range filter.StageIDs {
		stageID, ok := normalizeUUID(rawStageID)
		if !ok {
			continue
		}
		args = append(args, stageID)
		requestedStageValues = append(requestedStageValues, fmt.Sprintf("($%d::uuid)", len(args)))
	}
	if len(requestedStageValues) == 0 {
		return "", nil, nil
	}
	args = append(args, limit)
	limitIndex := len(args)
	boardSortExpression := pipelineBoardSortExpression("l")
	outerBoardSortExpression := pipelineBoardSortExpression("stage_lead")

	return `
		with requested_stages(stage_id) as (
			values ` + strings.Join(requestedStageValues, ", ") + `
		)
		select stage_lead.*
		from requested_stages requested_stage
		cross join lateral (
			select
				` + pipelineBoardLeadSelectFields(propertyVisibility) + `
			from public.leads l
			where ` + strings.Join(where, " and ") + `
			  and l.stage_id = requested_stage.stage_id
			order by ` + boardSortExpression + ` desc, l.id desc
			limit $` + fmt.Sprint(limitIndex) + `
		) stage_lead
		order by stage_lead.stage_id, ` + outerBoardSortExpression + ` desc, stage_lead.id desc
	`, args, nil
}

type pipelineBoardStageMetric struct {
	LeadCount  int64
	TotalValue float64
}

// listPipelineBoardStageMetrics deliberately aggregates every matching lead
// separately from the card preview query. This keeps stage totals exact while
// allowing the initial board to fetch only the first page from each stage.
func (repo Repository) listPipelineBoardStageMetrics(ctx context.Context, tenantContext tenant.Context, filter PipelineBoardFilter) (map[string]pipelineBoardStageMetric, error) {
	return listPipelineBoardStageMetricsWithQueryer(ctx, repo.db.Pool(), tenantContext, filter)
}

func listPipelineBoardStageMetricsWithQueryer(ctx context.Context, queryer pipelineBoardReadQueryer, tenantContext tenant.Context, filter PipelineBoardFilter) (map[string]pipelineBoardStageMetric, error) {
	query, args, err := listPipelineBoardStageMetricsQuery(tenantContext, filter)
	if err != nil {
		return nil, err
	}
	if query == "" {
		return scanPipelineBoardStageMetrics(nil, filter.StageIDs)
	}
	rows, err := queryer.Query(ctx, query, args...)
	if err != nil {
		return nil, err
	}
	return scanPipelineBoardStageMetrics(rows, filter.StageIDs)
}

func scanPipelineBoardStageMetrics(rows pgx.Rows, stageIDs []string) (map[string]pipelineBoardStageMetric, error) {
	metrics := map[string]pipelineBoardStageMetric{}
	for _, stageID := range stageIDs {
		metrics[stageID] = pipelineBoardStageMetric{}
	}
	if rows == nil {
		return metrics, nil
	}
	defer rows.Close()
	for rows.Next() {
		var stageID string
		var metric pipelineBoardStageMetric
		if err := rows.Scan(&stageID, &metric.LeadCount, &metric.TotalValue); err != nil {
			return nil, err
		}
		metrics[stageID] = metric
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return metrics, nil
}

func listPipelineBoardStageMetricsQuery(tenantContext tenant.Context, filter PipelineBoardFilter) (string, []any, error) {
	if strings.TrimSpace(filter.PipelineID) == "" || len(filter.StageIDs) == 0 {
		return "", nil, nil
	}

	where, args, err := buildPipelineLeadWhere(tenantContext, filter)
	if err != nil {
		return "", nil, err
	}
	args, propertyVisibility := appendCanonicalPropertyVisibility(args, tenantContext, "p")

	return `
		select
			l.stage_id::text,
			count(*)::bigint as lead_count,
			coalesce(sum(
				coalesce(
					nullif(l.valor_interesse::double precision, 0),
					nullif(p.preco::double precision, 0),
					0
				)
			), 0)::double precision as total_value
		from public.leads l
		left join public.properties p
		  on p.id = coalesce(l.interest_property_id, l.property_id)
		 and p.organization_id = l.organization_id
		 and ` + propertyVisibility + `
		where ` + strings.Join(where, " and ") + `
		group by l.stage_id
	`, args, nil
}

func buildPipelineLeadWhere(tenantContext tenant.Context, filter PipelineBoardFilter) ([]string, []any, error) {
	args := []any{
		tenantContext.OrganizationID,
		canViewAllLeads(tenantContext),
		tenantContext.UserID,
		tenantContext.HasPermission("lead_view_team"),
	}
	where := []string{
		"l.organization_id = $1::uuid",
		leadVisibilitySQL("$2", "$3", "$4", tenantContext.HasPermission(permissions.LeadViewOwn)),
	}

	add := func(clause string, value any) {
		args = append(args, value)
		where = append(where, fmt.Sprintf(clause, len(args)))
	}

	if strings.TrimSpace(filter.PipelineID) != "" {
		value, ok := normalizeUUID(filter.PipelineID)
		if !ok {
			return nil, nil, ErrInvalidInput
		}
		add("l.pipeline_id = $%d::uuid", value)
	}
	if strings.TrimSpace(filter.StageID) != "" {
		value, ok := normalizeUUID(filter.StageID)
		if !ok {
			return nil, nil, ErrInvalidInput
		}
		add("l.stage_id = $%d::uuid", value)
	}
	if len(filter.StageIDs) > 0 {
		normalized := []string{}
		for _, stageID := range filter.StageIDs {
			value, ok := normalizeUUID(stageID)
			if !ok {
				continue
			}
			normalized = appendUniqueString(normalized, value)
		}
		if len(normalized) == 0 {
			where = append(where, "false")
		} else {
			start := len(args) + 1
			for _, id := range normalized {
				args = append(args, id)
			}
			where = append(where, "l.stage_id in ("+uuidPlaceholders(start, normalized)+")")
		}
	}
	if strings.TrimSpace(filter.TeamID) != "" {
		teamID, ok := normalizeUUID(filter.TeamID)
		if !ok {
			return nil, nil, fmt.Errorf("%w: teamId is invalid", ErrInvalidInput)
		}
		// Pipeline, Contacts and Dashboard must use the same selected-team
		// cohort. The lead's team_id records queue provenance, which may differ
		// from the current assignee's team after redistribution.
		if filter.Unassigned {
			add("l.team_id = $%d::uuid", teamID)
		} else {
			add(currentAssigneeTeamFilterSQL, teamID)
		}
	}
	if filter.Unassigned {
		where = append(where, "l.assigned_user_id is null")
	} else if filter.FilterUserID != "" && filter.FilterUserID != "all" {
		value, ok := normalizeUUID(filter.FilterUserID)
		if !ok {
			return nil, nil, ErrInvalidInput
		}
		add("l.assigned_user_id = $%d::uuid", value)
	} else if filter.FilterUserIDsSet {
		if len(filter.FilterUserIDs) == 0 {
			where = append(where, "false")
		} else {
			normalized := []string{}
			for _, userID := range filter.FilterUserIDs {
				value, ok := normalizeUUID(userID)
				if !ok {
					continue
				}
				normalized = appendUniqueString(normalized, value)
			}
			if len(normalized) == 0 {
				where = append(where, "false")
			} else {
				start := len(args) + 1
				for _, id := range normalized {
					args = append(args, id)
				}
				where = append(where, "l.assigned_user_id in ("+uuidPlaceholders(start, normalized)+")")
			}
		}
	}
	if filter.FilterDealStatus != "" && filter.FilterDealStatus != "all" {
		add("l.deal_status = $%d", filter.FilterDealStatus)
	}
	if filter.FilterSource != "" && filter.FilterSource != "all" {
		add("l.source = $%d", filter.FilterSource)
	}
	if searchtext.PipelineTrim(filter.Search) != "" {
		value := searchtext.PipelinePattern(filter.Search)
		args = append(args, value)
		index := len(args)
		searchClause := searchtext.PipelineAnySQL([]string{"l.name", "l.phone", "l.email"}, fmt.Sprintf("$%d", index))
		// Plate, brand, model and the other custom fields of the lead answer the same search box.
		searchClause = fmt.Sprintf("(%s or %s)", searchClause, searchtext.LeadCustomFieldsSQL("l", searchtext.PipelineSQL, fmt.Sprintf("$%d", index)))
		if digits := searchtext.PipelinePhoneDigits(filter.Search); digits != "" {
			args = append(args, "%"+digits+"%")
			searchClause = fmt.Sprintf("(%s or %s)", searchClause, searchtext.PipelinePhoneSQL("l.phone", fmt.Sprintf("$%d", len(args))))
		}
		where = append(where, searchClause)
	}
	legacyFilterTag := filter.FilterTag
	if strings.EqualFold(strings.TrimSpace(legacyFilterTag), "all") {
		legacyFilterTag = ""
	}
	_, filterTags, err := normalizeLeadTagFilterIDs(legacyFilterTag, filter.FilterTags)
	if err != nil {
		return nil, nil, err
	}
	if len(filterTags) > 0 {
		add(`exists (
			select 1
			from public.lead_tags lt
			where lt.organization_id = $1::uuid
			  and lt.lead_id = l.id
			  and lt.tag_id = any($%d::uuid[])
		)`, filterTags)
	}

	addLeadAttributionFilterCondition(&args, &where, "l", "lm", leadAttributionFilter{
		Page:      filter.FilterPage,
		Campaign:  filter.FilterCampaign,
		Campaigns: filter.FilterCampaigns,
		AdSet:     filter.FilterAdSet,
		Ad:        filter.FilterAd,
	})
	appendLeadPropertyFilterConditions(&args, &where, "l", filter.Property)
	appendLeadCustomDateFilterCondition(&args, &where, "l", filter.CustomDate)

	dateMode := filter.DateMode
	if dateMode == "" {
		dateMode = PipelineBoardDateModeOperational
	}
	if dateMode != PipelineBoardDateModeOperational && dateMode != PipelineBoardDateModeOrigin {
		return nil, nil, ErrInvalidInput
	}
	createdAtClauses := []string{}
	terminalAtClauses := []string{}
	if filter.DateFrom != nil {
		args = append(args, *filter.DateFrom)
		createdAtClauses = append(createdAtClauses, fmt.Sprintf("l.created_at >= $%d", len(args)))
		terminalAtClauses = append(terminalAtClauses, fmt.Sprintf("terminal_at >= $%d", len(args)))
	}
	if filter.DateTo != nil {
		args = append(args, *filter.DateTo)
		createdAtClauses = append(createdAtClauses, fmt.Sprintf("l.created_at <= $%d", len(args)))
		terminalAtClauses = append(terminalAtClauses, fmt.Sprintf("terminal_at <= $%d", len(args)))
	}
	if len(createdAtClauses) > 0 {
		createdInPeriod := "(" + strings.Join(createdAtClauses, " and ") + ")"
		if dateMode == PipelineBoardDateModeOperational {
			terminalInPeriod := strings.ReplaceAll(strings.Join(terminalAtClauses, " and "), "terminal_at", `case
				when l.deal_status = 'won' then l.won_at
				when l.deal_status = 'lost' then l.lost_at
			end`)
			stageEnteredInPeriod := strings.ReplaceAll(strings.Join(terminalAtClauses, " and "), "terminal_at", "l.stage_entered_at")
			where = append(where, `(
				coalesce(l.deal_status, 'open') = 'open'
				or `+createdInPeriod+`
				or (l.deal_status in ('won', 'lost') and (`+terminalInPeriod+`))
				or (
					l.deal_status in ('won', 'lost')
					and (`+stageEnteredInPeriod+`)
					and exists (
						select 1
						from public.stages terminal_stage
						where terminal_stage.id = l.stage_id
						  and terminal_stage.organization_id = l.organization_id
						  and terminal_stage.is_active = true
						  and (
							(l.deal_status = 'won' and terminal_stage.is_won = true)
							or (l.deal_status = 'lost' and terminal_stage.is_lost = true)
						  )
					)
				)
			)`)
		} else {
			where = append(where, createdInPeriod)
		}
	}

	return where, args, nil
}

func pipelineBoardSortExpression(alias string) string {
	// The lead clock trigger initializes board_order_at for every lead attached
	// to a stage, and operational mutations advance it. Keeping this expression
	// to the bare column lets Postgres use idx_leads_board_order for both the
	// initial page and the keyset continuation.
	return alias + ".board_order_at"
}

func pipelineBoardLeadSelectFields(propertyVisibility string) string {
	propertyID := pipelineBoardVisiblePropertyIDSQL("property_id", propertyVisibility)
	interestPropertyID := pipelineBoardVisiblePropertyIDSQL("interest_property_id", propertyVisibility)
	return `
		l.id::text,
		l.name,
		l.phone,
		l.email,
		l.source,
		l.created_at,
		l.updated_at,
		l.stage_id::text,
		l.assigned_user_id::text,
		l.team_id::text,
		l.pipeline_id::text,
		l.message,
		l.stage_entered_at,
		l.board_order_at,
		l.organization_id::text,
		l.last_entry_at,
		l.reentry_count,
		l.whatsapp_avatar_url,
		l.whatsapp_avatar_storage_path,
		l.deal_status,
		l.valor_interesse::double precision,
		` + propertyID + ` as property_id,
		l.lost_reason,
		l.won_at,
		l.lost_at,
		` + interestPropertyID + ` as interest_property_id,
		l.first_response_at,
		l.first_response_seconds,
		l.first_response_is_automation,
		l.sla_status,
		l.sla_seconds_elapsed`
}

func pipelineBoardVisiblePropertyIDSQL(column string, propertyVisibility string) string {
	return `(select visible_property.id::text
		from public.properties visible_property
		where visible_property.organization_id = l.organization_id
		  and visible_property.id = l.` + column + `
		  and ` + propertyVisibility + `
		limit 1)`
}

func pipelineBoardLeadColumnFields() string {
	return `
		id,
		name,
		phone,
		email,
		source,
		created_at,
		updated_at,
		stage_id,
		assigned_user_id,
		team_id,
		pipeline_id,
		message,
		stage_entered_at,
		board_order_at,
		organization_id,
		last_entry_at,
		reentry_count,
		whatsapp_avatar_url,
		whatsapp_avatar_storage_path,
		deal_status,
		valor_interesse,
		property_id,
		lost_reason,
		won_at,
		lost_at,
		interest_property_id,
		first_response_at,
		first_response_seconds,
		first_response_is_automation,
		sla_status,
		sla_seconds_elapsed`
}

func scanPipelineBoardLead(row scanner, withTotal bool) (PipelineBoardLead, int64, error) {
	var lead PipelineBoardLead
	var total int64
	var phone, email, source, stageID, assignedUserID, teamID, pipelineID, message, organizationID pgtype.Text
	var lastEntryAt, stageEnteredAt, boardOrderAt, wonAt, lostAt, firstResponseAt pgtype.Timestamptz
	var legacyWhatsAppAvatarURL, whatsappAvatarStoragePath, dealStatus, propertyID, lostReason, interestPropertyID, slaStatus pgtype.Text
	var interestValue pgtype.Float8
	var firstResponseSeconds, slaSecondsElapsed pgtype.Int4
	var firstResponseIsAutomation pgtype.Bool

	dest := []any{
		&lead.ID,
		&lead.Name,
		&phone,
		&email,
		&source,
		&lead.CreatedAt,
		&lead.UpdatedAt,
		&stageID,
		&assignedUserID,
		&teamID,
		&pipelineID,
		&message,
		&stageEnteredAt,
		&boardOrderAt,
		&organizationID,
		&lastEntryAt,
		&lead.ReentryCount,
		&legacyWhatsAppAvatarURL,
		&whatsappAvatarStoragePath,
		&dealStatus,
		&interestValue,
		&propertyID,
		&lostReason,
		&wonAt,
		&lostAt,
		&interestPropertyID,
		&firstResponseAt,
		&firstResponseSeconds,
		&firstResponseIsAutomation,
		&slaStatus,
		&slaSecondsElapsed,
	}
	if withTotal {
		dest = append([]any{&total}, dest...)
	}
	if err := row.Scan(dest...); err != nil {
		return PipelineBoardLead{}, 0, err
	}

	lead.Phone = pipelineTextPtr(phone)
	lead.Email = pipelineTextPtr(email)
	lead.Source = textValueWithDefault(source, "manual")
	lead.StageID = pipelineTextPtr(stageID)
	lead.AssignedUserID = pipelineTextPtr(assignedUserID)
	lead.TeamID = pipelineTextPtr(teamID)
	lead.PipelineID = pipelineTextPtr(pipelineID)
	lead.Message = pipelineTextPtr(message)
	lead.OrganizationID = textValue(organizationID)
	lead.StageEnteredAt = pipelineTimePtr(stageEnteredAt)
	lead.BoardOrderAt = pipelineTimePtr(boardOrderAt)
	lead.LastEntryAt = pipelineTimePtr(lastEntryAt)
	lead.WhatsAppAvatarURL = nil
	lead.WhatsAppAvatarStoragePath = textPointer(whatsappAvatarStoragePath)
	lead.DealStatus = textValueWithDefault(dealStatus, "open")
	lead.PropertyID = pipelineTextPtr(propertyID)
	lead.LostReason = pipelineTextPtr(lostReason)
	lead.WonAt = pipelineTimePtr(wonAt)
	lead.LostAt = pipelineTimePtr(lostAt)
	lead.InterestPropertyID = pipelineTextPtr(interestPropertyID)
	lead.FirstResponseAt = pipelineTimePtr(firstResponseAt)
	lead.FirstResponseSeconds = pipelineIntPtr(firstResponseSeconds)
	lead.FirstResponseIsAutomation = pipelineBoolPtr(firstResponseIsAutomation)
	lead.SLAStatus = pipelineTextPtr(slaStatus)
	lead.SLASecondsElapsed = pipelineIntPtr(slaSecondsElapsed)
	if interestValue.Valid {
		value := interestValue.Float64
		lead.InterestValue = &value
	}
	lead.LeadMeta = []LeadEnrichmentMeta{}
	lead.Tags = []LeadEnrichmentTag{}
	lead.TasksCount = LeadEnrichmentTaskCount{}

	return lead, total, nil
}

func (repo Repository) attachPipelineBoardLeadEnrichments(ctx context.Context, tenantContext tenant.Context, leads []*PipelineBoardLead) error {
	if len(leads) == 0 {
		return nil
	}

	leadIDs := make([]string, 0, len(leads))
	for _, lead := range leads {
		leadIDs = append(leadIDs, lead.ID)
	}

	seeds, err := repo.listVisibleLeadEnrichmentSeeds(ctx, tenantContext, leadIDs)
	if err != nil {
		return err
	}
	// Fail closed if a card vanished or left the actor's scope after the snapshot.
	if len(seeds) != len(leadIDs) {
		return ErrLeadNotFound
	}
	// Storage can wait on HTTP, so keep the final queue audience read after it.
	repo.hydratePipelineBoardLeadAvatars(ctx, tenantContext.OrganizationID, leads)
	queuePools := make(map[string]queuePoolProjection, len(leads))
	enrichments, err := repo.enrichLeadSeeds(ctx, tenantContext, seeds, queuePools)
	if err != nil {
		return err
	}
	enrichmentsByLead := map[string]LeadEnrichment{}
	for _, enrichment := range enrichments {
		enrichmentsByLead[enrichment.LeadID] = enrichment
	}

	for _, lead := range leads {
		projection := queuePools[lead.ID]
		lead.QueuePool = projection.Metadata
		if projection.Access != nil {
			lead.CanOperate = false
		}
		redactPipelineLeadPoolContact(lead)
		enrichment, ok := enrichmentsByLead[lead.ID]
		if !ok {
			continue
		}
		lead.Assignee = enrichment.Assignee
		lead.InterestProperty = enrichment.InterestProperty
		lead.LeadMeta = enrichment.LeadMeta
		lead.Tags = enrichment.Tags
		lead.TasksCount = enrichment.TasksCount
	}
	return nil
}

func firstNonEmpty(values ...string) string {
	for _, value := range values {
		value = strings.TrimSpace(value)
		if value != "" {
			return value
		}
	}

	return ""
}
