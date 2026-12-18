package publicapi

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
)

const (
	defaultLeadPageSize = 50
	maxLeadPageSize     = 100
)

// LeadListFilter narrows GET /v1/public/api/leads. Results are ordered by
// updated_at then id, so a client can sync with updated_since + cursor.
type LeadListFilter struct {
	Limit        int
	UpdatedSince *time.Time
	PipelineID   string
	StageID      string
	Phone        string
	Email        string
	Cursor       *leadCursor
}

type leadCursor struct {
	UpdatedAt time.Time `json:"u"`
	ID        string    `json:"i"`
}

type LeadPage struct {
	Data       []json.RawMessage `json:"data"`
	NextCursor *string           `json:"next_cursor"`
}

func encodeLeadCursor(cursor leadCursor) string {
	raw, _ := json.Marshal(cursor)
	return base64.RawURLEncoding.EncodeToString(raw)
}

func decodeLeadCursor(value string) (*leadCursor, error) {
	value = strings.TrimSpace(value)
	if value == "" {
		return nil, nil
	}
	raw, err := base64.RawURLEncoding.DecodeString(value)
	if err != nil {
		return nil, ErrInvalidInput
	}
	var cursor leadCursor
	if err := json.Unmarshal(raw, &cursor); err != nil || !isUUID(cursor.ID) || cursor.UpdatedAt.IsZero() {
		return nil, ErrInvalidInput
	}
	return &cursor, nil
}

// publicLeadJSON is the stable lead shape of the public API: where the lead is
// (funnel, column, broker) plus contact and origin data.
const publicLeadJSON = `
	jsonb_strip_nulls(jsonb_build_object(
		'id', lead.id,
		'name', lead.name,
		'email', lead.email,
		'phone', lead.phone,
		'message', lead.message,
		'source', lead.source,
		'source_detail', lead.source_detail,
		'deal_status', lead.deal_status,
		'pipeline', case when pipeline.id is null then null else jsonb_build_object('id', pipeline.id, 'name', pipeline.name) end,
		'stage', case when stage.id is null then null else jsonb_build_object(
			'id', stage.id,
			'name', stage.name,
			'position', stage.position,
			'is_won', coalesce(stage.is_won, false),
			'is_lost', coalesce(stage.is_lost, false)
		) end,
		'stage_entered_at', lead.stage_entered_at,
		'assigned_user', case when assignee.id is null then null else jsonb_build_object('id', assignee.id, 'name', assignee.name, 'email', assignee.email) end,
		'interest_property_id', coalesce(lead.interest_property_id, lead.property_id),
		'property_code', lead.property_code,
		'tags', coalesce((
			select jsonb_agg(jsonb_build_object('id', tag.id, 'name', tag.name) order by tag.name)
			from public.lead_tags lead_tag
			join public.tags tag
			  on tag.id = lead_tag.tag_id
			 and tag.organization_id = lead.organization_id
			where lead_tag.lead_id = lead.id
		), '[]'::jsonb),
		'utm_source', lead.utm_source,
		'utm_medium', lead.utm_medium,
		'utm_campaign', lead.utm_campaign,
		'utm_content', lead.utm_content,
		'utm_term', lead.utm_term,
		'won_at', lead.won_at,
		'lost_at', lead.lost_at,
		'lost_reason', lead.lost_reason,
		'created_at', lead.created_at,
		'updated_at', lead.updated_at
	))`

const publicLeadFrom = `
	from public.leads lead
	left join public.pipelines pipeline
	  on pipeline.id = lead.pipeline_id
	 and pipeline.organization_id = lead.organization_id
	left join public.stages stage
	  on stage.id = lead.stage_id
	 and stage.organization_id = lead.organization_id
	left join public.users assignee
	  on assignee.id = lead.assigned_user_id`

func (repo Repository) ListLeads(ctx context.Context, organizationID string, filter LeadListFilter) (LeadPage, error) {
	limit := filter.Limit
	if limit <= 0 {
		limit = defaultLeadPageSize
	}
	if limit > maxLeadPageSize {
		limit = maxLeadPageSize
	}
	args := []any{organizationID, limit + 1}
	where := []string{"lead.organization_id = $1::uuid"}
	add := func(clause string, value any) {
		args = append(args, value)
		where = append(where, strings.ReplaceAll(clause, "?", "$"+strconv.Itoa(len(args))))
	}
	if filter.UpdatedSince != nil {
		add("lead.updated_at >= ?::timestamptz", filter.UpdatedSince.UTC())
	}
	if filter.PipelineID != "" {
		add("lead.pipeline_id = ?::uuid", filter.PipelineID)
	}
	if filter.StageID != "" {
		add("lead.stage_id = ?::uuid", filter.StageID)
	}
	if filter.Email != "" {
		add("lower(lead.email) = lower(?)", filter.Email)
	}
	if filter.Phone != "" {
		add("regexp_replace(coalesce(lead.phone, ''), '[^0-9]', '', 'g') like '%' || ?", filter.Phone)
	}
	if filter.Cursor != nil {
		args = append(args, filter.Cursor.UpdatedAt.UTC(), filter.Cursor.ID)
		where = append(where, "(lead.updated_at, lead.id) > ($"+strconv.Itoa(len(args)-1)+"::timestamptz, $"+strconv.Itoa(len(args))+"::uuid)")
	}

	rows, err := repo.db.Pool().Query(ctx, `
		select `+publicLeadJSON+`, lead.updated_at, lead.id::text
		`+publicLeadFrom+`
		where `+strings.Join(where, " and ")+`
		order by lead.updated_at asc, lead.id asc
		limit $2
	`, args...)
	if err != nil {
		return LeadPage{}, err
	}
	defer rows.Close()

	page := LeadPage{Data: []json.RawMessage{}}
	var last leadCursor
	for rows.Next() {
		var raw []byte
		var cursor leadCursor
		if err := rows.Scan(&raw, &cursor.UpdatedAt, &cursor.ID); err != nil {
			return LeadPage{}, err
		}
		if len(page.Data) == limit {
			next := encodeLeadCursor(last)
			page.NextCursor = &next
			break
		}
		page.Data = append(page.Data, json.RawMessage(raw))
		last = cursor
	}
	return page, rows.Err()
}

func (repo Repository) GetLead(ctx context.Context, organizationID string, leadID string) (json.RawMessage, error) {
	if !isUUID(leadID) {
		return nil, ErrNotFound
	}
	var raw []byte
	err := repo.db.Pool().QueryRow(ctx, `
		select `+publicLeadJSON+`
		`+publicLeadFrom+`
		where lead.organization_id = $1::uuid
		  and lead.id = $2::uuid
	`, organizationID, leadID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, ErrNotFound
	}
	if err != nil {
		return nil, err
	}
	return json.RawMessage(raw), nil
}

// ListPipelines returns the active funnels with their active columns, in board order.
func (repo Repository) ListPipelines(ctx context.Context, organizationID string) ([]json.RawMessage, error) {
	rows, err := repo.db.Pool().Query(ctx, `
		select jsonb_build_object(
			'id', pipeline.id,
			'name', pipeline.name,
			'is_default', coalesce(pipeline.is_default, false),
			'stages', coalesce((
				select jsonb_agg(jsonb_build_object(
					'id', stage.id,
					'name', stage.name,
					'position', stage.position,
					'is_won', coalesce(stage.is_won, false),
					'is_lost', coalesce(stage.is_lost, false)
				) order by stage.position asc, stage.created_at asc)
				from public.stages stage
				where stage.pipeline_id = pipeline.id
				  and stage.organization_id = pipeline.organization_id
				  and coalesce(stage.is_active, true) = true
			), '[]'::jsonb)
		)
		from public.pipelines pipeline
		where pipeline.organization_id = $1::uuid
		  and coalesce(pipeline.is_active, true) = true
		order by pipeline.position asc nulls last, pipeline.created_at asc
	`, organizationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []json.RawMessage{}
	for rows.Next() {
		var raw []byte
		if err := rows.Scan(&raw); err != nil {
			return nil, err
		}
		items = append(items, json.RawMessage(raw))
	}
	return items, rows.Err()
}
