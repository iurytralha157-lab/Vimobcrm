package leads

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

// Custom fields let an organization outside real estate (vehicle protection,
// insurance) keep its own lead data: plate, chassis, quota. The definitions say
// which fields the organization uses; the values live in one object per lead.
// They stay out of the lead row on purpose, so the lead create/update commands
// and their revisions are untouched.

const maxLeadCustomFieldValueLength = 500

type leadCustomFieldDefinition struct {
	Key      string `json:"key"`
	Label    string `json:"label"`
	Type     string `json:"type"`
	Position int    `json:"position"`
}

type leadCustomFieldValues struct {
	Values map[string]string `json:"values"`
}

type leadCustomFieldValuesRequest struct {
	Values map[string]string `json:"values"`
}

const leadCustomFieldDefinitionsSQL = `
	select d.field_key, d.label, d.field_type, d.position
	from private.lead_custom_field_definitions d
	where d.organization_id = $1::uuid
	  and d.is_active = true
	order by d.position asc, d.label asc, d.field_key asc
	limit 200`

func (handler Handler) ListCustomFieldDefinitions(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	definitions, err := handler.repo.leadCustomFieldDefinitions(r.Context(), actor.OrganizationID)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string][]leadCustomFieldDefinition{"data": definitions})
}

func (handler Handler) ShowCustomFieldValues(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	values, err := handler.repo.leadCustomFieldValues(r.Context(), actor, r.PathValue("id"))
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]leadCustomFieldValues{"data": values})
}

func (handler Handler) SaveCustomFieldValues(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	request, ok := httpserver.DecodeJSONValue[leadCustomFieldValuesRequest](w, r, 1<<17)
	if !ok {
		return
	}
	values, err := handler.repo.saveLeadCustomFieldValues(r.Context(), actor, r.PathValue("id"), request.Values)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]leadCustomFieldValues{"data": values})
}

func (repo Repository) leadCustomFieldDefinitions(ctx context.Context, organizationID string) ([]leadCustomFieldDefinition, error) {
	definitions := []leadCustomFieldDefinition{}
	rows, err := repo.db.Pool().Query(ctx, leadCustomFieldDefinitionsSQL, organizationID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var definition leadCustomFieldDefinition
		if err := rows.Scan(&definition.Key, &definition.Label, &definition.Type, &definition.Position); err != nil {
			return nil, err
		}
		definitions = append(definitions, definition)
	}
	return definitions, rows.Err()
}

// Reading goes through Get, so the values follow exactly who may see the lead.
func (repo Repository) leadCustomFieldValues(ctx context.Context, actor tenant.Context, leadID string) (leadCustomFieldValues, error) {
	lead, err := repo.Get(ctx, actor, leadID)
	if err != nil {
		return leadCustomFieldValues{}, err
	}

	var raw string
	err = repo.db.Pool().QueryRow(ctx, `
		select v.field_values::text
		from private.lead_custom_field_values v
		where v.organization_id = $1::uuid
		  and v.lead_id = $2::uuid
	`, actor.OrganizationID, lead.ID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return leadCustomFieldValues{Values: map[string]string{}}, nil
	}
	if err != nil {
		return leadCustomFieldValues{}, err
	}
	return decodeLeadCustomFieldValues(raw)
}

// Saving merges: keys sent with text are written, keys sent empty are cleared
// and keys not sent keep what they had. Only who may operate the lead saves.
func (repo Repository) saveLeadCustomFieldValues(ctx context.Context, actor tenant.Context, leadID string, input map[string]string) (leadCustomFieldValues, error) {
	lead, err := repo.Get(ctx, actor, leadID)
	if err != nil {
		return leadCustomFieldValues{}, err
	}
	if lead.CanOperate == nil || !*lead.CanOperate {
		return leadCustomFieldValues{}, tenant.ErrOrganizationAccessDenied
	}

	definitions, err := repo.leadCustomFieldDefinitions(ctx, actor.OrganizationID)
	if err != nil {
		return leadCustomFieldValues{}, err
	}
	allowed := make(map[string]struct{}, len(definitions))
	for _, definition := range definitions {
		allowed[definition.Key] = struct{}{}
	}
	set, unset, err := normalizeLeadCustomFieldValues(input, allowed)
	if err != nil {
		return leadCustomFieldValues{}, err
	}

	encoded, err := json.Marshal(set)
	if err != nil {
		return leadCustomFieldValues{}, err
	}
	var raw string
	err = repo.db.Pool().QueryRow(ctx, `
		insert into private.lead_custom_field_values as v (lead_id, organization_id, field_values, updated_by, updated_at)
		values ($2::uuid, $1::uuid, $3::jsonb, $5::uuid, now())
		on conflict (lead_id) do update
		set field_values = (v.field_values || excluded.field_values) - $4::text[],
		    updated_by = excluded.updated_by,
		    updated_at = now()
		where v.organization_id = excluded.organization_id
		returning v.field_values::text
	`, actor.OrganizationID, lead.ID, string(encoded), unset, actor.UserID).Scan(&raw)
	if errors.Is(err, pgx.ErrNoRows) {
		return leadCustomFieldValues{}, ErrLeadNotFound
	}
	if err != nil {
		return leadCustomFieldValues{}, err
	}
	return decodeLeadCustomFieldValues(raw)
}

func normalizeLeadCustomFieldValues(input map[string]string, allowed map[string]struct{}) (map[string]string, []string, error) {
	set := map[string]string{}
	unset := []string{}
	for key, value := range input {
		if _, ok := allowed[key]; !ok {
			return nil, nil, fmt.Errorf("%w: campo personalizado desconhecido: %s", ErrInvalidInput, key)
		}
		value = strings.TrimSpace(value)
		if value == "" {
			unset = append(unset, key)
			continue
		}
		if utf8.RuneCountInString(value) > maxLeadCustomFieldValueLength {
			return nil, nil, fmt.Errorf("%w: o campo %s aceita ate %d caracteres", ErrInvalidInput, key, maxLeadCustomFieldValueLength)
		}
		set[key] = value
	}
	return set, unset, nil
}

func decodeLeadCustomFieldValues(raw string) (leadCustomFieldValues, error) {
	decoded := map[string]any{}
	if err := json.Unmarshal([]byte(raw), &decoded); err != nil {
		return leadCustomFieldValues{}, err
	}
	values := make(map[string]string, len(decoded))
	for key, value := range decoded {
		if text, ok := value.(string); ok {
			values[key] = text
		}
	}
	return leadCustomFieldValues{Values: values}, nil
}
