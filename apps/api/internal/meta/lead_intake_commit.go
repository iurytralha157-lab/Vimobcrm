package meta

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/realtime"
)

var errMetaIntakeRouteChanged = errors.New("Meta lead intake route generation changed")
var errMetaIntakeRealtimeBusy = errors.New("Meta lead intake realtime cursor is busy")

func metaIntakeMutationReason(err error) string {
	switch {
	case errors.Is(err, errMetaIntakeRouteChanged):
		return itemReasonRouteChanged
	case errors.Is(err, errMetaIntakeRealtimeBusy):
		return itemReasonRealtimeBusy
	default:
		return ""
	}
}

const lockMetaIntakeRouteQuery = `
	select true
	from public.meta_integrations as integration
	join public.meta_form_configs as form
	  on form.organization_id = integration.organization_id and form.integration_id = integration.id
	where integration.organization_id = $1::uuid
	  and integration.id = $2::uuid and form.id = $3::uuid
	  and btrim(integration.page_id) = btrim($4) and btrim(form.form_id) = btrim($5)
	  and coalesce(integration.is_connected, false) and coalesce(form.is_active, true)
	  and integration.route_revision = $6 and form.route_revision = $7
	for no key update of integration, form
`

// A canceled or changed route rolls back all pending domain writes. The row
// locks are taken at the transaction tail, after provider calls have returned.
func lockMetaIntakeRoute(ctx context.Context, tx pgx.Tx, change leadgenChange, integration metaIntegration, form metaFormConfig) error {
	if integration.RouteRevision < 1 || form.RouteRevision < 1 {
		if _, claimed := ctx.Value(webhookEventClaimContextKey{}).(webhookEventClaim); !claimed {
			return nil
		}
		return errMetaIntakeRouteChanged
	}
	var matched bool
	err := tx.QueryRow(ctx, lockMetaIntakeRouteQuery, integration.OrganizationID, integration.ID, form.ID,
		change.PageID, change.FormID, integration.RouteRevision, form.RouteRevision).Scan(&matched)
	if errors.Is(err, pgx.ErrNoRows) {
		return errMetaIntakeRouteChanged
	}
	return err
}

func appendMetaIntakeRealtime(ctx context.Context, tx pgx.Tx, organizationID, leadID string, change leadgenChange, reentry bool) error {
	acquired, err := realtime.TryLockEventCursor(ctx, tx, realtime.CursorMetaIntake)
	if err != nil {
		return err
	}
	if !acquired {
		return errMetaIntakeRealtimeBusy
	}
	_, err = tx.Exec(ctx, `
		insert into private.realtime_events (organization_id, event_type, data)
		values ($1::uuid, 'lead.meta_webhook_received', jsonb_build_object(
		  'leadId', $2::text, 'leadgenId', $3::text, 'formId', $4::text, 'pageId', $5::text, 'reentry', $6::boolean
		))
	`, organizationID, leadID, change.LeadgenID, change.FormID, change.PageID, reentry)
	return err
}
