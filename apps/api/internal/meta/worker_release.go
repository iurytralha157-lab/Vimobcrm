package meta

import (
	"context"
	"errors"
)

var errWebhookReleaseFailed = errors.New("meta webhook drain could not release its claim")

const releaseWebhookEventQuery = `
	update public.meta_webhook_events
	set status = 'received', next_retry_at = null
	where id = $1::uuid
	  and status = 'processing'
	  and next_retry_at = $2::timestamptz
	  and next_retry_at > clock_timestamp()
`

func (repo Repository) ReleaseWebhookEvent(ctx context.Context, claim webhookEventClaim) error {
	if claim.ID == "" || claim.ExpiresAt.IsZero() {
		return errWebhookClaimLost
	}
	tag, err := repo.db.Pool().Exec(ctx, releaseWebhookEventQuery, claim.ID, claim.ExpiresAt)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errWebhookClaimLost
	}
	return nil
}
