package webhooks

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// resolveFixedIntakeAssignee returns the fixed broker chosen for this webhook
// or API key when that person is still an active member of the organization.
// Someone who left (or was deactivated) is skipped and the queues decide, so a
// lead never lands on a person who cannot see it.
func resolveFixedIntakeAssignee(ctx context.Context, tx pgx.Tx, webhook incomingWebhook) (*string, error) {
	if webhook.TargetUserID == nil {
		return nil, nil
	}
	userID, ok := normalizeUUID(*webhook.TargetUserID)
	if !ok {
		return nil, nil
	}
	var active bool
	err := tx.QueryRow(ctx, `
		select exists (
			select 1
			from public.organization_members member
			join public.users person on person.id = member.user_id
			where member.organization_id = $1::uuid
			  and member.user_id = $2::uuid
			  and member.is_active = true
			  and person.is_active = true
		)
	`, webhook.OrganizationID, userID).Scan(&active)
	if err != nil {
		return nil, err
	}
	if !active {
		return nil, nil
	}
	return &userID, nil
}

// saveIntakeCustomFields keeps only the keys the organization created as
// custom fields (active definitions) and merges them into the lead's values.
func saveIntakeCustomFields(ctx context.Context, tx pgx.Tx, organizationID string, leadID string, fields map[string]string) error {
	if len(fields) == 0 {
		return nil
	}
	encoded, err := json.Marshal(fields)
	if err != nil {
		return err
	}
	_, err = tx.Exec(ctx, `
		insert into private.lead_custom_field_values as v (lead_id, organization_id, field_values, updated_at)
		select $2::uuid, $1::uuid, jsonb_object_agg(item.key, item.value), now()
		from jsonb_each_text($3::jsonb) as item
		join private.lead_custom_field_definitions as definition
		  on definition.organization_id = $1::uuid
		 and definition.is_active = true
		 and definition.field_key = item.key
		having count(*) > 0
		on conflict (lead_id) do update
		set field_values = v.field_values || excluded.field_values,
		    updated_at = now()
		where v.organization_id = excluded.organization_id
	`, organizationID, leadID, string(encoded))
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return err
	}
	return nil
}

func nullableFloat(value *float64) any {
	if value == nil {
		return nil
	}
	return *value
}

// clearsValue is true when the request sent the key with an empty value: the
// screen uses that to go back to "the queues decide".
func clearsValue(value *string) bool {
	return value != nil && cleanString(value) == nil
}

// setWebhookTargetUser writes the fixed broker in its own statement so the rest
// of the webhook keeps saving before migration 20261218030000 is applied.
func (repo Repository) setWebhookTargetUser(ctx context.Context, organizationID string, webhookID string, userID *string) error {
	_, err := repo.db.Pool().Exec(ctx, `
		update public.webhooks_integrations
		set target_user_id = $3::uuid,
		    updated_at = now()
		where organization_id = $1::uuid
		  and id = $2::uuid
		  and type = 'incoming'
	`, organizationID, webhookID, nullableString(userID))
	if isUndefinedColumn(err) {
		return ErrIntakeDestinationNotReady
	}
	return err
}

func isUndefinedColumn(err error) bool {
	var pgError *pgconn.PgError
	return errors.As(err, &pgError) && pgError.Code == "42703"
}
