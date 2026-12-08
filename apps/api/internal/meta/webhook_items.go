package meta

import (
	"context"
	"errors"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgconn"
)

const (
	itemProcessed     = "processed"
	itemDuplicate     = "duplicate"
	itemDiscarded     = "discarded"
	itemWaitingRoute  = "waiting_route"
	itemWaitingConfig = "waiting_config"
	itemRetry         = "retry"
	itemPermanent     = "permanent_failure"
	itemQuarantined   = "quarantined"

	itemReasonRouteMissing  = "route_unavailable"
	itemReasonRouteConflict = "route_ambiguous"
	itemReasonOwnerChanged  = "route_owner_changed"
	itemReasonRouteChanged  = "route_generation_changed"
	itemReasonRealtimeBusy  = "realtime_cursor_busy"
	itemReasonMapping       = "mapping_review"
	itemReasonInvalid       = "invalid_item"
	itemReasonDiscarded     = "intentional_discard"
	itemReasonProvider      = "provider_details_unavailable"
	itemReasonPermanent     = "permanent_failure"
	itemReasonTemporary     = "temporary_failure"
	itemReasonExpired       = "retry_window_expired"
)

const webhookItemWindow = 7 * 24 * time.Hour

var errWebhookItemOwnerChanged = errors.New("Meta item route owner changed")

type webhookItemOutcome struct {
	State          string     `json:"state,omitempty"`
	Reason         string     `json:"reason,omitempty"`
	Organization   string     `json:"organization_id,omitempty"`
	Attempts       int        `json:"attempts,omitempty"`
	DueAt          *time.Time `json:"due_at,omitempty"`
	LeadID         string     `json:"lead_id,omitempty"`
	Reentry        bool       `json:"reentry,omitempty"`
	ConversationID string     `json:"conversation_id,omitempty"`
	MessageID      string     `json:"message_id,omitempty"`
}

type webhookItemContextKey struct{}

type webhookItemRun struct {
	Key      string
	Previous webhookItemOutcome
}

type webhookItemExecer interface {
	Exec(context.Context, string, ...any) (pgconn.CommandTag, error)
}

func webhookItemKey(kind string, position int) string {
	return kind + ":" + strconv.Itoa(position)
}

func (outcome webhookItemOutcome) shouldProcess(now time.Time) bool {
	switch outcome.State {
	case "", itemWaitingRoute, itemWaitingConfig, itemRetry:
		return outcome.DueAt == nil || !outcome.DueAt.After(now)
	default:
		return false
	}
}

func (outcome webhookItemOutcome) responseStatus() string {
	switch outcome.State {
	case itemProcessed, itemDuplicate:
		return outcome.State
	case itemPermanent, itemRetry, itemQuarantined:
		return "failed"
	default:
		return "skipped"
	}
}

func (job webhookEventJob) itemResponseStatus(key string, outcome webhookItemOutcome) string {
	if outcome.State == itemProcessed && job.Outcomes[key].State == itemProcessed {
		return itemDuplicate
	}
	return outcome.responseStatus()
}

func settleWebhookItem(previous webhookItemOutcome, status, reason, organization string, received, now time.Time) webhookItemOutcome {
	outcome := webhookItemOutcome{Attempts: previous.Attempts + 1, Organization: organization}
	if outcome.Organization == "" {
		outcome.Organization = previous.Organization
	}
	outcome.Reason = reason
	switch status {
	case "processed":
		outcome.State = itemProcessed
	case "duplicate":
		outcome.State = itemDuplicate
	default:
		switch reason {
		case itemReasonRouteMissing:
			outcome.State = itemWaitingRoute
		case itemReasonMapping:
			outcome.State = itemWaitingConfig
		case itemReasonRouteConflict, itemReasonOwnerChanged, itemReasonRouteChanged:
			outcome.State = itemQuarantined
		case itemReasonInvalid, itemReasonPermanent:
			outcome.State = itemPermanent
		case itemReasonDiscarded:
			outcome.State = itemDiscarded
		default:
			outcome.State = itemRetry
			if outcome.Reason == "" {
				outcome.Reason = itemReasonTemporary
			}
		}
	}

	switch outcome.State {
	case itemWaitingRoute, itemWaitingConfig, itemRetry:
		maxAttempts := 5
		delay := time.Duration(2*outcome.Attempts) * time.Minute
		if outcome.State != itemRetry {
			maxAttempts = 29
			delays := [...]time.Duration{30 * time.Second, time.Minute, 2 * time.Minute, 5 * time.Minute, 15 * time.Minute, 30 * time.Minute}
			delay = 6 * time.Hour
			if outcome.Attempts <= len(delays) {
				delay = delays[outcome.Attempts-1]
			}
		}
		dueAt := now.Add(delay)
		if outcome.Attempts >= maxAttempts || !dueAt.Before(received.Add(webhookItemWindow)) {
			outcome.State = itemQuarantined
		} else {
			outcome.DueAt = &dueAt
		}
	}
	return outcome
}

func checkpointWebhookItem(ctx context.Context, executor webhookItemExecer, claim webhookEventClaim, key string, outcome webhookItemOutcome) error {
	tag, err := executor.Exec(ctx, `
		update public.meta_webhook_events
		set payload = jsonb_set(
			case when jsonb_typeof(payload) = 'object' then payload else '{}'::jsonb end,
			'{vimob_item_outcomes}',
			case when jsonb_typeof(payload->'vimob_item_outcomes') = 'object'
			  then payload->'vimob_item_outcomes' else '{}'::jsonb end || jsonb_build_object($3::text, $4::jsonb),
			true
		)
		where id = $1::uuid and status = 'processing'
		  and next_retry_at = $2::timestamptz and next_retry_at > clock_timestamp()
	`, claim.ID, claim.ExpiresAt, key, jsonb(outcome))
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errWebhookClaimLost
	}
	return nil
}

// Bind the owner before an effect. A crash after the domain transaction and
// before the terminal checkpoint can only repeat the idempotent work in this
// organization. Messaging binds within its existing receipt-locked tx.
func bindWebhookItemOrganization(ctx context.Context, executor webhookItemExecer, organization string) error {
	run, tracking := ctx.Value(webhookItemContextKey{}).(webhookItemRun)
	claim, claimed := ctx.Value(webhookEventClaimContextKey{}).(webhookEventClaim)
	if !tracking || !claimed {
		return nil
	}
	if run.Previous.Organization != "" {
		if run.Previous.Organization != organization {
			return errWebhookItemOwnerChanged
		}
		return nil
	}
	outcome := run.Previous
	outcome.Organization = organization
	return checkpointWebhookItem(ctx, executor, claim, run.Key, outcome)
}

type webhookReceiptOutcome struct {
	Status       string
	Reason       string
	Organization string
	DueAt        *time.Time
}

func (repo Repository) processWebhookItem(ctx context.Context, job webhookEventJob, key string, process func(context.Context, webhookItemOutcome, time.Time) webhookItemOutcome) (webhookItemOutcome, error) {
	previous := job.Outcomes[key]
	now := time.Now().UTC()
	if !previous.shouldProcess(now) {
		return previous, nil
	}

	outcome := previous
	if !now.Before(job.ReceivedAt.Add(webhookItemWindow)) {
		outcome = webhookItemOutcome{State: itemQuarantined, Reason: itemReasonExpired, Organization: previous.Organization, Attempts: previous.Attempts}
	} else {
		itemCtx := context.WithValue(ctx, webhookItemContextKey{}, webhookItemRun{Key: key, Previous: previous})
		outcome = process(itemCtx, previous, now)
	}
	return outcome, checkpointWebhookItem(ctx, repo.db.Pool(), job.Claim, key, outcome)
}

func (repo Repository) finishWebhookItems(ctx context.Context, claim webhookEventClaim, receipt webhookReceiptOutcome) error {
	tag, err := repo.db.Pool().Exec(ctx, `
		update public.meta_webhook_events
		set organization_id = $3::uuid,
		    status = $4,
		    error_message = $5,
		    last_error = $5,
		    processed_at = case when $6::timestamptz is null then now() else null end,
		    attempts = coalesce(attempts, 0) + 1,
		    next_retry_at = $6
		where id = $1::uuid and status = 'processing'
		  and next_retry_at = $2::timestamptz and next_retry_at > clock_timestamp()
	`, claim.ID, claim.ExpiresAt, nullableString(receipt.Organization), receipt.Status, nullableString(receipt.Reason), receipt.DueAt)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return errWebhookClaimLost
	}
	return nil
}

func summarizeWebhookItems(outcomes []webhookItemOutcome) webhookReceiptOutcome {
	receipt := webhookReceiptOutcome{Status: "skipped"}
	allOwned := len(outcomes) > 0
	pendingReason := ""
	for _, item := range outcomes {
		if item.DueAt != nil && (receipt.DueAt == nil || item.DueAt.Before(*receipt.DueAt)) {
			receipt.DueAt = item.DueAt
			pendingReason = item.Reason
		}
		if item.State == itemPermanent || item.State == itemQuarantined {
			if receipt.Status != "failed" {
				receipt.Reason = item.Reason
			}
			receipt.Status = "failed"
		} else if item.State == itemProcessed && receipt.Status != "failed" {
			receipt.Status = "processed"
		} else if item.State == itemDuplicate && receipt.Status == "skipped" {
			receipt.Status = "duplicate"
		}
		if item.Organization == "" || item.Reason == itemReasonOwnerChanged || item.Reason == itemReasonRouteConflict || item.Reason == itemReasonRouteChanged {
			allOwned = false
		} else if receipt.Organization == "" {
			receipt.Organization = item.Organization
		} else if receipt.Organization != item.Organization {
			allOwned = false
		}
	}
	if receipt.DueAt != nil {
		receipt.Status = "deferred"
		receipt.Reason = pendingReason
	}
	if !allOwned {
		receipt.Organization = ""
	}
	return receipt
}
