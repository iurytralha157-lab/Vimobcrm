package leads

import (
	"fmt"
	"net/url"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5/pgtype"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/pgvalue"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/searchtext"
)

const (
	defaultPipelineBoardLimit = 12
	maxPipelineBoardLimit     = 100
	maxPipelineBoardSources   = 500
	maxPipelineMetaFilterText = 255
)

type PipelineBoardDateMode string

const (
	PipelineBoardDateModeOperational PipelineBoardDateMode = "operational"
	PipelineBoardDateModeOrigin      PipelineBoardDateMode = "origin"
)

type PipelineBoardFilter struct {
	PipelineID       string
	StageID          string
	StageIDs         []string
	Offset           int
	Limit            int
	Search           string
	Unassigned       bool
	TeamID           string
	FilterUserID     string
	FilterUserIDs    []string
	FilterUserIDsSet bool
	FilterTag        string
	FilterTags       []string
	FilterDealStatus string
	FilterPage       string
	FilterCampaign   string
	FilterCampaigns  []string
	FilterAdSet      string
	FilterAd         string
	FilterSource     string
	DateFrom         *time.Time
	DateTo           *time.Time
	DateMode         PipelineBoardDateMode
	CursorBefore     *time.Time
	CursorBeforeID   string
	Property         leadPropertyFilter
	CustomDate       leadCustomDateFilter
}

type PipelineBoardStage struct {
	ID             string              `json:"id"`
	OrganizationID string              `json:"organization_id"`
	PipelineID     string              `json:"pipeline_id"`
	Name           string              `json:"name"`
	Color          *string             `json:"color"`
	StageKey       *string             `json:"stage_key"`
	Position       int                 `json:"position"`
	IsWon          bool                `json:"is_won"`
	IsLost         bool                `json:"is_lost"`
	IsQualified    bool                `json:"is_qualified"`
	SLAHours       *int                `json:"sla_hours"`
	IsActive       bool                `json:"is_active"`
	CreatedAt      time.Time           `json:"created_at"`
	UpdatedAt      time.Time           `json:"updated_at"`
	Leads          []PipelineBoardLead `json:"leads"`
	TotalLeadCount int64               `json:"total_lead_count"`
	TotalValue     float64             `json:"total_value"`
	HasMore        bool                `json:"has_more"`
}

type PipelineBoardLead struct {
	ID                        string                  `json:"id"`
	Name                      string                  `json:"name"`
	Phone                     *string                 `json:"phone"`
	Email                     *string                 `json:"email"`
	Source                    string                  `json:"source"`
	CreatedAt                 time.Time               `json:"created_at"`
	UpdatedAt                 time.Time               `json:"updated_at"`
	StageID                   *string                 `json:"stage_id"`
	AssignedUserID            *string                 `json:"assigned_user_id"`
	TeamID                    *string                 `json:"team_id"`
	CanOperate                bool                    `json:"can_operate"`
	CanProgress               bool                    `json:"can_progress"`
	QueuePool                 *QueuePoolMetadata      `json:"queuePool,omitempty"`
	PipelineID                *string                 `json:"pipeline_id"`
	Message                   *string                 `json:"message"`
	StageEnteredAt            *time.Time              `json:"stage_entered_at"`
	BoardOrderAt              *time.Time              `json:"board_order_at"`
	OrganizationID            string                  `json:"organization_id"`
	LastEntryAt               *time.Time              `json:"last_entry_at"`
	ReentryCount              int                     `json:"reentry_count"`
	WhatsAppAvatarURL         *string                 `json:"whatsapp_avatar_url"`
	DealStatus                string                  `json:"deal_status"`
	InterestValue             *float64                `json:"valor_interesse"`
	PropertyID                *string                 `json:"property_id"`
	LostReason                *string                 `json:"lost_reason"`
	WonAt                     *time.Time              `json:"won_at"`
	LostAt                    *time.Time              `json:"lost_at"`
	InterestPropertyID        *string                 `json:"interest_property_id"`
	FirstResponseAt           *time.Time              `json:"first_response_at"`
	FirstResponseSeconds      *int                    `json:"first_response_seconds"`
	FirstResponseIsAutomation *bool                   `json:"first_response_is_automation"`
	SLAStatus                 *string                 `json:"sla_status"`
	SLASecondsElapsed         *int                    `json:"sla_seconds_elapsed"`
	Assignee                  *LeadEnrichmentUser     `json:"assignee"`
	InterestProperty          *LeadEnrichmentProperty `json:"interest_property"`
	LeadMeta                  []LeadEnrichmentMeta    `json:"lead_meta"`
	Tags                      []LeadEnrichmentTag     `json:"tags"`
	TasksCount                LeadEnrichmentTaskCount `json:"tasks_count"`

	WhatsAppAvatarStoragePath *string `json:"-"`
}

type PipelineStageLeadsResponse struct {
	StageID string              `json:"stageId"`
	Leads   []PipelineBoardLead `json:"leads"`
	HasMore bool                `json:"hasMore"`
}

type PipelineStageCountsResponse struct {
	Data map[string]int64 `json:"data"`
}

type LeadMetaFilters struct {
	Pages     []LeadMetaPageOption     `json:"pages"`
	Campaigns []LeadMetaCampaignOption `json:"campaigns"`
	Adsets    []LeadMetaAdsetOption    `json:"adsets"`
	Ads       []LeadMetaAdOption       `json:"ads"`
	Sources   []string                 `json:"sources"`
}

type LeadMetaPageOption struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type LeadMetaCampaignOption struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type LeadMetaAdsetOption struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	CampaignID string `json:"campaignId"`
}

type LeadMetaAdOption struct {
	ID         string `json:"id"`
	Name       string `json:"name"`
	AdsetID    string `json:"adsetId"`
	CampaignID string `json:"campaignId"`
}

func ParsePipelineBoardFilter(values url.Values) (PipelineBoardFilter, error) {
	limit := parsePipelineBoundedInt(values.Get("limit"), defaultPipelineBoardLimit, 1, maxPipelineBoardLimit)
	offset := parsePipelineBoundedInt(values.Get("offset"), 0, 0, 100000)
	dateFrom, err := parseOptionalTime(values.Get("dateFrom"))
	if err != nil {
		return PipelineBoardFilter{}, err
	}
	dateModeRaw := values.Get("dateMode")
	legacyDateModeRaw := values.Get("date_mode")
	if strings.TrimSpace(dateModeRaw) != "" && strings.TrimSpace(legacyDateModeRaw) != "" && strings.TrimSpace(dateModeRaw) != strings.TrimSpace(legacyDateModeRaw) {
		return PipelineBoardFilter{}, fmt.Errorf("%w: conflicting dateMode", ErrInvalidInput)
	}
	if strings.TrimSpace(dateModeRaw) == "" {
		dateModeRaw = legacyDateModeRaw
	}
	dateMode, err := parsePipelineBoardDateMode(dateModeRaw)
	if err != nil {
		return PipelineBoardFilter{}, err
	}
	dateTo, err := parseOptionalTime(values.Get("dateTo"))
	if err != nil {
		return PipelineBoardFilter{}, err
	}
	if dateFrom != nil && dateTo != nil && dateFrom.After(*dateTo) {
		return PipelineBoardFilter{}, fmt.Errorf("%w: dateFrom must not be after dateTo", ErrInvalidInput)
	}
	cursorBeforeRaw := strings.TrimSpace(values.Get("cursorBefore"))
	cursorBeforeIDRaw := strings.TrimSpace(values.Get("cursorBeforeId"))
	if (cursorBeforeRaw == "") != (cursorBeforeIDRaw == "") {
		return PipelineBoardFilter{}, fmt.Errorf("%w: cursorBefore and cursorBeforeId must be provided together", ErrInvalidInput)
	}
	var cursorBefore *time.Time
	cursorBeforeID := ""
	if cursorBeforeRaw != "" {
		cursorBefore, err = parseOptionalTime(cursorBeforeRaw)
		if err != nil {
			return PipelineBoardFilter{}, fmt.Errorf("%w: invalid cursorBefore", ErrInvalidInput)
		}
		var ok bool
		cursorBeforeID, ok = normalizeUUID(cursorBeforeIDRaw)
		if !ok {
			return PipelineBoardFilter{}, fmt.Errorf("%w: invalid cursorBeforeId", ErrInvalidInput)
		}
	}

	filterUserIDs, filterUserIDsSet := parseOptionalCSV(values, "filterUserIds")
	stageIDs, _ := parseOptionalCSV(values, "stageIds")
	legacyFilterTag := strings.TrimSpace(values.Get("filterTag"))
	if strings.EqualFold(legacyFilterTag, "all") {
		legacyFilterTag = ""
	}
	filterTag, filterTags, err := normalizeLeadTagFilterIDs(
		legacyFilterTag,
		splitLeadTagFilterValues(values["filterTags"]),
	)
	if err != nil {
		return PipelineBoardFilter{}, err
	}
	unassigned := false
	if rawUnassigned := strings.TrimSpace(values.Get("unassigned")); rawUnassigned != "" {
		unassigned, err = strconv.ParseBool(rawUnassigned)
		if err != nil {
			return PipelineBoardFilter{}, fmt.Errorf("%w: invalid unassigned", ErrInvalidInput)
		}
	}
	filterPage := strings.TrimSpace(values.Get("filterPage"))
	if len([]rune(filterPage)) > maxPipelineMetaFilterText {
		return PipelineBoardFilter{}, fmt.Errorf("%w: filterPage is too long", ErrInvalidInput)
	}
	filterCampaigns, err := normalizeDashboardCampaignFilterIDs(values.Get("filterCampaign"), values["filterCampaigns"])
	if err != nil {
		return PipelineBoardFilter{}, err
	}
	for _, value := range filterCampaigns {
		if strings.ContainsRune(value, '\x00') {
			return PipelineBoardFilter{}, fmt.Errorf("%w: invalid filterCampaigns", ErrInvalidInput)
		}
	}
	for name, maximum := range map[string]int{"search": 180, "filterSource": maxLeadSourceFilterLength, "filterPage": 255, "filterAdSet": 255, "filterAd": 255} {
		value := strings.TrimSpace(values.Get(name))
		if name == "search" {
			value = searchtext.PipelineTrim(values.Get(name))
		}
		if len([]rune(value)) > maximum || strings.ContainsRune(value, '\x00') {
			return PipelineBoardFilter{}, fmt.Errorf("%w: %s is invalid", ErrInvalidInput, name)
		}
	}
	if status := cleanContactFilterValue(values.Get("filterDealStatus")); status != "" && !validEnum(status, "open", "won", "lost") {
		return PipelineBoardFilter{}, fmt.Errorf("%w: filterDealStatus is invalid", ErrInvalidInput)
	}
	propertyFilter, err := parseLeadPropertyFilter(values)
	if err != nil {
		return PipelineBoardFilter{}, err
	}
	customDateFilter, err := parseLeadCustomDateFilter(values)
	if err != nil {
		return PipelineBoardFilter{}, err
	}

	return PipelineBoardFilter{
		PipelineID:       strings.TrimSpace(values.Get("pipelineId")),
		StageID:          strings.TrimSpace(values.Get("stageId")),
		StageIDs:         stageIDs,
		Offset:           offset,
		Limit:            limit,
		Search:           searchtext.PipelineTrim(values.Get("search")),
		Unassigned:       unassigned,
		TeamID:           strings.TrimSpace(values.Get("teamId")),
		FilterUserID:     strings.TrimSpace(values.Get("filterUserId")),
		FilterUserIDs:    filterUserIDs,
		FilterUserIDsSet: filterUserIDsSet,
		FilterTag:        filterTag,
		FilterTags:       filterTags,
		FilterDealStatus: strings.TrimSpace(values.Get("filterDealStatus")),
		FilterPage:       filterPage,
		FilterCampaign:   strings.TrimSpace(values.Get("filterCampaign")),
		FilterCampaigns:  filterCampaigns,
		FilterAdSet:      strings.TrimSpace(values.Get("filterAdSet")),
		FilterAd:         strings.TrimSpace(values.Get("filterAd")),
		FilterSource:     strings.TrimSpace(values.Get("filterSource")),
		DateFrom:         dateFrom,
		DateTo:           dateTo,
		DateMode:         dateMode,
		CursorBefore:     cursorBefore,
		CursorBeforeID:   cursorBeforeID,
		Property:         propertyFilter,
		CustomDate:       customDateFilter,
	}, nil
}

func parsePipelineBoardDateMode(raw string) (PipelineBoardDateMode, error) {
	switch PipelineBoardDateMode(strings.TrimSpace(raw)) {
	case "":
		return "", nil
	case PipelineBoardDateModeOperational:
		return PipelineBoardDateModeOperational, nil
	case PipelineBoardDateModeOrigin:
		return PipelineBoardDateModeOrigin, nil
	default:
		return "", fmt.Errorf("%w: invalid dateMode", ErrInvalidInput)
	}
}

func parsePipelineBoundedInt(raw string, fallback int, min int, max int) int {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return fallback
	}
	value, err := strconv.Atoi(raw)
	if err != nil {
		return fallback
	}
	if value < min {
		return min
	}
	if value > max {
		return max
	}

	return value
}

func parseOptionalTime(raw string) (*time.Time, error) {
	raw = strings.TrimSpace(raw)
	if raw == "" {
		return nil, nil
	}
	value, err := time.Parse(time.RFC3339, raw)
	if err != nil {
		return nil, fmt.Errorf("%w: invalid date", ErrInvalidInput)
	}

	return &value, nil
}

func parseOptionalCSV(values url.Values, key string) ([]string, bool) {
	rawValues, ok := values[key]
	if !ok {
		return nil, false
	}

	out := []string{}
	for _, raw := range rawValues {
		for _, part := range strings.Split(raw, ",") {
			part = strings.TrimSpace(part)
			if part == "" || part == "__none__" {
				continue
			}
			out = append(out, part)
		}
	}

	return out, true
}

func pipelineTextPtr(value pgtype.Text) *string {
	return pgvalue.TextPointer(value)
}

func pipelineTimePtr(value pgtype.Timestamptz) *time.Time {
	if !value.Valid {
		return nil
	}

	return &value.Time
}

func pipelineBoolPtr(value pgtype.Bool) *bool {
	if !value.Valid {
		return nil
	}

	return &value.Bool
}

func pipelineIntPtr(value pgtype.Int4) *int {
	if !value.Valid {
		return nil
	}
	valueInt := int(value.Int32)

	return &valueInt
}

func sortLeadMetaOptions(filters *LeadMetaFilters) {
	sort.Slice(filters.Pages, func(i, j int) bool {
		leftName := strings.ToLower(filters.Pages[i].Name)
		rightName := strings.ToLower(filters.Pages[j].Name)
		if leftName != rightName {
			return leftName < rightName
		}
		return filters.Pages[i].ID < filters.Pages[j].ID
	})
	sort.Slice(filters.Campaigns, func(i, j int) bool {
		return strings.ToLower(filters.Campaigns[i].Name) < strings.ToLower(filters.Campaigns[j].Name)
	})
	sort.Slice(filters.Adsets, func(i, j int) bool {
		return strings.ToLower(filters.Adsets[i].Name) < strings.ToLower(filters.Adsets[j].Name)
	})
	sort.Slice(filters.Ads, func(i, j int) bool {
		return strings.ToLower(filters.Ads[i].Name) < strings.ToLower(filters.Ads[j].Name)
	})
}
