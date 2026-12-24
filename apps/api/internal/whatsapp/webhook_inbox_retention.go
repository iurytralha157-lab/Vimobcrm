package whatsapp

import (
	"context"
	"time"
)

const (
	webhookInboxCleanupBatch = 1000
	// Rows skipped by a pass (locked, or part of an unfinished receipt family)
	// are revisited when the next pass starts from the oldest row again.
	webhookInboxCleanupPassInterval = 7 * 24 * time.Hour
)

// webhookInboxCleanupCursor remembers how far a cleanup pass has read. Preserved
// rows stay at the head of the table, so a pass that always restarted from the
// oldest row would eventually reread only them and never delete anything.
type webhookInboxCleanupCursor struct {
	createdAt time.Time
	id        string
	startedAt time.Time
}

// forPass restarts from the oldest row once the current pass is old enough.
func (cursor webhookInboxCleanupCursor) forPass(now time.Time) webhookInboxCleanupCursor {
	if cursor.startedAt.IsZero() || now.Sub(cursor.startedAt) >= webhookInboxCleanupPassInterval {
		return webhookInboxCleanupCursor{startedAt: now}
	}
	return cursor
}

// CleanupExpiredWebhookInbox reads one batch from the oldest processed row.
func (repo Repository) CleanupExpiredWebhookInbox(ctx context.Context, limit int) (int64, error) {
	deleted, _, err := repo.cleanupExpiredWebhookInboxAfter(ctx, webhookInboxCleanupCursor{}, limit)
	return deleted, err
}

// cleanupExpiredWebhookInboxAfter deletes only processed rows older than 30 days
// whose content is not needed anymore: receipts, connection events and messages
// already saved in whatsapp_messages. A message that was suppressed, has no row
// or has no saved content is kept, because the inbox may hold its only copy.
//
// Frozen pre-v1 rows are preserved by a delete guard and a restrictive foreign
// key, so selecting a single one would abort the entire batch on every run.
// Receipt families expire atomically; a family that is not fully eligible in
// this batch is deferred to the next pass. Its parts are inserted together,
// microseconds apart, which bounds the sibling lookup.
func (repo Repository) cleanupExpiredWebhookInboxAfter(ctx context.Context, cursor webhookInboxCleanupCursor, limit int) (int64, webhookInboxCleanupCursor, error) {
	if limit < 1 || limit > 10000 {
		limit = webhookInboxCleanupBatch
	}
	// The zero time and UUID precede every row and keep the cursor a plain index bound.
	afterID := cursor.id
	if afterID == "" {
		afterID = "00000000-0000-0000-0000-000000000000"
	}
	var deleted int64
	var lastCreatedAt *time.Time
	var lastID *string
	if err := repo.db.Pool().QueryRow(ctx, `
		with scanned as materialized (
			select inbox.id, inbox.organization_id, inbox.session_id, inbox.processing_epoch,
			       inbox.created_at, inbox.event_type,
			       inbox.payload #>> '{data,Info,ID}' as provider_message_id,
			       coalesce(inbox.payload #>> '{__vimob_ingress,routing_key}', '') like 'receipt-target:%' as receipt_target,
			       inbox.payload #>> '{__vimob_ingress,receipt_effect,version}' as family_version,
			       inbox.payload #>> '{__vimob_ingress,receipt_effect,parent_event_key}' as family_key
			from public.whatsapp_webhook_inbox inbox
			where inbox.status = 'processed'
			  and inbox.expires_at < now()
			  and inbox.created_at < now() - interval '30 days'
			  and (inbox.created_at, inbox.id) > ($2::timestamptz, $3::uuid)
			  and not exists (
			    select 1
			    from private.whatsapp_webhook_legacy_routing_freeze frozen
			    where frozen.inbox_id = inbox.id
			  )
			order by inbox.created_at, inbox.id
			limit $1
			for update of inbox skip locked
		), expired as (
			select candidate.id
			from scanned candidate
			where (
			    candidate.event_type in ('receipt', 'connected', 'loggedout', 'disconnected', 'pairsuccess')
			    or (
			      candidate.event_type in ('message', 'sendmessage')
			      and exists (
			        select 1
			        from public.whatsapp_messages message
			        where message.session_id = candidate.session_id
			          and message.message_id = candidate.provider_message_id
			          and message.capture_state is distinct from 'suppressed'
			          and (coalesce(message.content, '') <> '' or message.media_storage_path is not null)
			      )
			    )
			  )
			  and (
			    not candidate.receipt_target
			    or candidate.family_version is distinct from '1'
			    or not exists (
			      select 1
			      from public.whatsapp_webhook_inbox sibling
			      where sibling.organization_id = candidate.organization_id
			        and sibling.session_id = candidate.session_id
			        and sibling.processing_epoch = candidate.processing_epoch
			        and sibling.created_at between candidate.created_at - interval '1 second'
			                                   and candidate.created_at + interval '1 second'
			        and sibling.payload #>> '{__vimob_ingress,receipt_effect,parent_event_key}' = candidate.family_key
			        and not exists (select 1 from scanned selected where selected.id = sibling.id)
			    )
			  )
		), deleted as (
			delete from public.whatsapp_webhook_inbox inbox
			using expired
			where inbox.id = expired.id
			returning inbox.id
		)
		select (select count(*) from deleted),
		       (select created_at from scanned order by created_at desc, id desc limit 1),
		       (select id::text from scanned order by created_at desc, id desc limit 1)
	`, limit, cursor.createdAt, afterID).Scan(&deleted, &lastCreatedAt, &lastID); err != nil {
		return 0, cursor, err
	}
	if lastCreatedAt != nil && lastID != nil {
		cursor.createdAt, cursor.id = *lastCreatedAt, *lastID
	}
	provenanceLimit := limit
	if provenanceLimit > 250 {
		provenanceLimit = 250
	}
	var deletedProvenance int64
	if err := repo.db.Pool().QueryRow(ctx, `
		select private.cleanup_whatsapp_webhook_routing_provenance($1)::bigint
	`, provenanceLimit).Scan(&deletedProvenance); err != nil {
		return deleted, cursor, err
	}
	return deleted, cursor, nil
}
