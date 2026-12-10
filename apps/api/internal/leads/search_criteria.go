package leads

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

// The search criteria say what the lead is looking for: property type, city,
// neighborhood, top value and minimum counts. They are asked in the new-lead
// form and edited in the card, where they also filter the stock suggestions.
// Like the custom fields, they stay out of the lead row so the lead
// create/update commands and their revisions are untouched.

const (
	maxLeadSearchCriteriaTextLength = 120
	maxLeadSearchCriteriaCount      = 9
	maxLeadSearchCriteriaValue      = 99_999_999_999
)

type leadSearchCriteria struct {
	Tipo      string `json:"tipo"`
	Cidade    string `json:"cidade"`
	Bairro    string `json:"bairro"`
	ValorMax  int64  `json:"valor_max"`
	Quartos   int    `json:"quartos"`
	Suites    int    `json:"suites"`
	Banheiros int    `json:"banheiros"`
	Vagas     int    `json:"vagas"`
}

type leadSearchCriteriaDocument struct {
	Criteria leadSearchCriteria `json:"criteria"`
}

func (handler Handler) ShowSearchCriteria(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	criteria, err := handler.repo.leadSearchCriteria(r.Context(), actor, r.PathValue("id"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]leadSearchCriteriaDocument{"data": {Criteria: criteria}})
}

func (handler Handler) SaveSearchCriteria(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	request, ok := httpserver.DecodeJSONValue[leadSearchCriteriaDocument](w, r, 1<<14)
	if !ok {
		return
	}
	criteria, err := handler.repo.saveLeadSearchCriteria(r.Context(), actor, r.PathValue("id"), request.Criteria)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]leadSearchCriteriaDocument{"data": {Criteria: criteria}})
}

// Reading goes through Get, so the criteria follow exactly who may see the lead.
func (repo Repository) leadSearchCriteria(ctx context.Context, actor tenant.Context, leadID string) (leadSearchCriteria, error) {
	lead, err := repo.Get(ctx, actor, leadID)
	if err != nil {
		return leadSearchCriteria{}, err
	}

	var raw string
	err = repo.db.Pool().QueryRow(ctx, `
		select c.criteria::text
		from private.lead_search_criteria c
		where c.organization_id = $1::uuid
		  and c.lead_id = $2::uuid
	`, actor.OrganizationID, lead.ID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return leadSearchCriteria{}, nil
	}
	if err != nil {
		return leadSearchCriteria{}, err
	}
	return decodeLeadSearchCriteria(raw), nil
}

// Saving replaces the whole document. Only who may operate the lead saves.
func (repo Repository) saveLeadSearchCriteria(ctx context.Context, actor tenant.Context, leadID string, input leadSearchCriteria) (leadSearchCriteria, error) {
	lead, err := repo.Get(ctx, actor, leadID)
	if err != nil {
		return leadSearchCriteria{}, err
	}
	if lead.CanOperate == nil || !*lead.CanOperate {
		return leadSearchCriteria{}, tenant.ErrOrganizationAccessDenied
	}

	criteria, err := normalizeLeadSearchCriteria(input)
	if err != nil {
		return leadSearchCriteria{}, err
	}
	encoded, err := json.Marshal(criteria)
	if err != nil {
		return leadSearchCriteria{}, err
	}
	var raw string
	err = repo.db.Pool().QueryRow(ctx, `
		insert into private.lead_search_criteria as c (lead_id, organization_id, criteria, updated_by, updated_at)
		values ($2::uuid, $1::uuid, $3::jsonb, $4::uuid, now())
		on conflict (lead_id) do update
		set criteria = excluded.criteria,
		    updated_by = excluded.updated_by,
		    updated_at = now()
		where c.organization_id = excluded.organization_id
		returning c.criteria::text
	`, actor.OrganizationID, lead.ID, string(encoded), actor.UserID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return leadSearchCriteria{}, ErrLeadNotFound
	}
	if err != nil {
		return leadSearchCriteria{}, err
	}
	return decodeLeadSearchCriteria(raw), nil
}

func normalizeLeadSearchCriteria(input leadSearchCriteria) (leadSearchCriteria, error) {
	input.Tipo = strings.TrimSpace(input.Tipo)
	input.Cidade = strings.TrimSpace(input.Cidade)
	input.Bairro = strings.TrimSpace(input.Bairro)
	for _, text := range []string{input.Tipo, input.Cidade, input.Bairro} {
		if utf8.RuneCountInString(text) > maxLeadSearchCriteriaTextLength {
			return leadSearchCriteria{}, ErrInvalidInput
		}
	}
	if input.ValorMax < 0 || input.ValorMax > maxLeadSearchCriteriaValue {
		return leadSearchCriteria{}, ErrInvalidInput
	}
	for _, count := range []int{input.Quartos, input.Suites, input.Banheiros, input.Vagas} {
		if count < 0 || count > maxLeadSearchCriteriaCount {
			return leadSearchCriteria{}, ErrInvalidInput
		}
	}
	return input, nil
}

// A stored document that no longer parses reads as "nothing chosen" instead of failing the card.
func decodeLeadSearchCriteria(raw string) leadSearchCriteria {
	var criteria leadSearchCriteria
	if err := json.Unmarshal([]byte(raw), &criteria); err != nil {
		return leadSearchCriteria{}
	}
	normalized, err := normalizeLeadSearchCriteria(criteria)
	if err != nil {
		return leadSearchCriteria{}
	}
	return normalized
}
