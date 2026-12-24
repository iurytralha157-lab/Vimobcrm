package whatsapp

import (
	"context"
	"encoding/json"
	"testing"
	"time"
)

func TestReceiptEffectRetentionKeepsUnresolvedFamilyAndCallbackDedup(t *testing.T) {
	ctx, db := webhookDependencyDatabase(t)
	f := newWebhookDependencyFixture(t, ctx, db, "receipt-effect-retention")
	repo := NewRepository(db, nil, StorageConfig{})
	configureReceiptEffectFixture(t, ctx, repo, f)
	raw := []byte(`{"event":"receipt","data":{"MessageIDs":["RETAIN-KNOWN","RETAIN-FUTURE","RETAIN-DEAD"],"status":"read"}}`)
	envelope := receiptEffectFixtureEnvelope(f, raw)
	first, err := repo.AcceptEvolutionWebhook(ctx, envelope)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool().Exec(ctx, `
		update public.whatsapp_webhook_inbox
		set status = case payload #>> '{__vimob_ingress,receipt_effect,ordinal}'
		      when '0' then 'processed' when '1' then 'retry' else 'dead' end,
		    attempts = 1, expires_at = now() - interval '1 second', created_at = created_at - interval '31 days'
		where organization_id=$1::uuid and session_id=$2::uuid
	`, f.organizationID, f.sessionID); err != nil {
		t.Fatal(err)
	}
	annotatedLegacy, err := annotateEvolutionWebhookRouting([]byte(`{"event":"receipt","data":{}}`))
	if err != nil {
		t.Fatal(err)
	}
	legacyParts, err := attachEvolutionWebhookRoutingSnapshots(ctx, nil, evolutionWebhookSession{OrganizationID: f.organizationID, ID: f.sessionID}, []evolutionWebhookDurablePart{{Payload: annotatedLegacy}}, 1, false, false, false)
	if err != nil {
		t.Fatal(err)
	}
	var legacyID string
	if err := db.Pool().QueryRow(ctx, `
		insert into public.whatsapp_webhook_inbox
		  (organization_id,session_id,event_key,event_type,payload,status,attempts,expires_at,created_at,processing_epoch)
		values ($1::uuid,$2::uuid,$3,'receipt',$4::jsonb,'processed',1,now()-interval '1 second',now()-interval '31 days',1)
		returning id::text
	`, f.organizationID, f.sessionID, f.suffix+"-legacy-expired", string(legacyParts[0].Payload)).Scan(&legacyID); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.CleanupExpiredWebhookInbox(ctx, 100); err != nil {
		t.Fatal(err)
	}
	var retained, legacy int
	if err := db.Pool().QueryRow(ctx, `
		select count(*) filter (where payload #>> '{__vimob_ingress,receipt_effect,version}'='1')::int,
		       count(*) filter (where id=$3::uuid)::int
		from public.whatsapp_webhook_inbox where organization_id=$1::uuid and session_id=$2::uuid
	`, f.organizationID, f.sessionID, legacyID).Scan(&retained, &legacy); err != nil || retained != 3 || legacy != 0 {
		t.Fatalf("retention lost a live receipt family or changed legacy cleanup: retained=%d legacy=%d err=%v", retained, legacy, err)
	}
	replay, err := repo.AcceptEvolutionWebhook(ctx, envelope)
	if err != nil || !replay.Duplicate || replay.ID != first.ID {
		t.Fatalf("callback replay must retain exact first-part dedup: %+v / %v", replay, err)
	}
	var count int
	if err := db.Pool().QueryRow(ctx, `select count(*)::int from public.whatsapp_webhook_inbox where organization_id=$1::uuid`, f.organizationID).Scan(&count); err != nil || count != 3 {
		t.Fatalf("replay left receipt residue: count=%d err=%v", count, err)
	}
	// Once every effect is actually terminal, the normal 30-day inbox retention
	// may remove the family. No dead effect is treated as successful to do so.
	if _, err := db.Pool().Exec(ctx, `update public.whatsapp_webhook_inbox set status='processed' where organization_id=$1::uuid`, f.organizationID); err != nil {
		t.Fatal(err)
	}
	if _, err := db.Pool().Exec(ctx, `update public.whatsapp_webhook_inbox set expires_at=now()+interval '1 hour' where id=$1::uuid`, first.ID); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.CleanupExpiredWebhookInbox(ctx, 100); err != nil {
		t.Fatal(err)
	}
	if err := db.Pool().QueryRow(ctx, `select count(*)::int from public.whatsapp_webhook_inbox where organization_id=$1::uuid`, f.organizationID).Scan(&count); err != nil || count != 3 {
		t.Fatalf("partially expired receipt family must remain intact: count=%d err=%v", count, err)
	}
	if _, err := db.Pool().Exec(ctx, `update public.whatsapp_webhook_inbox set expires_at=now()-interval '1 second' where organization_id=$1::uuid`, f.organizationID); err != nil {
		t.Fatal(err)
	}
	if _, err := repo.CleanupExpiredWebhookInbox(ctx, 1); err != nil {
		t.Fatal(err)
	}
	if err := db.Pool().QueryRow(ctx, `select count(*)::int from public.whatsapp_webhook_inbox where organization_id=$1::uuid`, f.organizationID).Scan(&count); err != nil || count != 3 {
		t.Fatalf("batch boundary split a receipt family: count=%d err=%v", count, err)
	}
	if _, err := repo.CleanupExpiredWebhookInbox(ctx, 100); err != nil {
		t.Fatal(err)
	}
	if err := db.Pool().QueryRow(ctx, `select count(*)::int from public.whatsapp_webhook_inbox where organization_id=$1::uuid`, f.organizationID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("completed receipt family did not expire: count=%d err=%v", count, err)
	}
}

func TestExpiredInboxCleanupKeepsProtectedRows(t *testing.T) {
	ctx, db := webhookDependencyDatabase(t)
	f := newWebhookDependencyFixture(t, ctx, db, "protected-inbox-retention")
	repo := NewRepository(db, nil, StorageConfig{})
	insert := func(label, eventType, status, age string) string {
		t.Helper()
		var id string
		if err := db.Pool().QueryRow(ctx, `
			insert into public.whatsapp_webhook_inbox
			  (organization_id,session_id,event_key,event_type,payload,status,attempts,expires_at,created_at,processing_epoch)
			values ($1::uuid,$2::uuid,$3,$4,jsonb_build_object('data',jsonb_build_object('Info',jsonb_build_object('ID',$5::text))),
			  $6,1,now()-interval '1 second',now()-$7::interval,1)
			returning id::text
		`, f.organizationID, f.sessionID, f.suffix+"-"+label, eventType, f.suffix+"-"+label, status, age).Scan(&id); err != nil {
			t.Fatal(err)
		}
		return id
	}
	saveMessage := func(label, content, media, captureState string) {
		t.Helper()
		if _, err := db.Pool().Exec(ctx, `
			insert into public.whatsapp_messages
			  (organization_id,session_id,conversation_id,lead_id,message_id,from_me,message_type,content,media_storage_path,capture_state)
			values ($1::uuid,$2::uuid,$3::uuid,$4::uuid,$5,false,'text',nullif($6,''),nullif($7,''),$8)
		`, f.organizationID, f.sessionID, f.conversationID, f.leadID, f.suffix+"-"+label, content, media, captureState); err != nil {
			t.Fatal(err)
		}
	}
	// Protected rows are the oldest ones, as they become after the first pass.
	frozenID := insert("frozen", "receipt", "processed", "50 days")
	kept := map[string]string{"frozen": frozenID}
	kept["suppressed"] = insert("suppressed", "message", "processed", "49 days")
	kept["missing"] = insert("missing", "message", "processed", "48 days")
	kept["empty"] = insert("empty", "sendmessage", "processed", "47 days")
	kept["unknown"] = insert("unknown", "buttonclick", "processed", "46 days")
	kept["dead"] = insert("dead", "receipt", "dead", "45 days")
	kept["recent"] = insert("recent", "receipt", "processed", "29 days")
	insert("saved-text", "message", "processed", "44 days")
	insert("saved-media", "sendmessage", "processed", "43 days")
	insert("receipt", "receipt", "processed", "42 days")
	insert("connected", "connected", "processed", "41 days")
	saveMessage("suppressed", "synthetic", "", "suppressed")
	saveMessage("empty", "", "", "captured")
	saveMessage("saved-text", "synthetic", "", "captured")
	saveMessage("saved-media", "", "synthetic/path", "captured")
	t.Cleanup(func() {
		cleanupCtx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		if _, err := db.Pool().Exec(cleanupCtx, `
			delete from private.whatsapp_webhook_legacy_routing_freeze where inbox_id=$1::uuid
		`, frozenID); err != nil {
			t.Errorf("cleanup frozen legacy fixture: %v", err)
		}
	})
	if _, err := db.Pool().Exec(ctx, `
		insert into private.whatsapp_webhook_legacy_routing_freeze
		  (inbox_id,organization_id,session_id,event_key,processing_lane,original_status,prepared_release_sha)
		select id,organization_id,session_id,event_key,processing_lane,'pending',repeat('0',40)
		from public.whatsapp_webhook_inbox where id=$1::uuid
	`, frozenID); err != nil {
		t.Fatal(err)
	}
	// Four preserved rows precede the expired ones, twice the batch size: only a
	// cursor that advances past them can reach the rows that must be deleted.
	cursor := webhookInboxCleanupCursor{}.forPass(time.Now())
	for batch, want := range []int64{0, 0, 2, 2, 0} {
		deleted, next, err := repo.cleanupExpiredWebhookInboxAfter(ctx, cursor, 2)
		if err != nil {
			t.Fatalf("cleanup batch %d was aborted by a preserved row: %v", batch, err)
		}
		if deleted != want {
			t.Fatalf("cleanup batch %d deleted %d rows, want %d", batch, deleted, want)
		}
		cursor = next
	}
	var total int
	if err := db.Pool().QueryRow(ctx, `
		select count(*)::int from public.whatsapp_webhook_inbox where organization_id=$1::uuid
	`, f.organizationID).Scan(&total); err != nil || total != len(kept) {
		t.Fatalf("preserved rows = %d, want %d: %v", total, len(kept), err)
	}
	for label, id := range kept {
		var exists bool
		if err := db.Pool().QueryRow(ctx, `select exists(select 1 from public.whatsapp_webhook_inbox where id=$1::uuid)`, id).Scan(&exists); err != nil || !exists {
			t.Errorf("%s row must be preserved: exists=%v err=%v", label, exists, err)
		}
	}
}

func TestWebhookInboxCleanupCursorRestartsOnlyAfterPassInterval(t *testing.T) {
	now := time.Date(2026, 12, 24, 12, 0, 0, 0, time.UTC)
	cursor := webhookInboxCleanupCursor{}.forPass(now)
	cursor.createdAt, cursor.id = now.AddDate(0, 0, -31), "synthetic"
	if next := cursor.forPass(now.Add(webhookInboxCleanupPassInterval - time.Second)); next != cursor {
		t.Fatalf("cursor restarted before the pass interval: %+v", next)
	}
	if next := cursor.forPass(now.Add(webhookInboxCleanupPassInterval)); next.id != "" || !next.createdAt.IsZero() {
		t.Fatalf("cursor did not restart after the pass interval: %+v", next)
	}
}

func TestReceiptEffectMarkerCannotProtectUnclassifiedProviderPayload(t *testing.T) {
	envelope := evolutionWebhookEnvelope{EventType: "unknown", EventKey: "synthetic-untrusted-marker", Payload: []byte(`{
		"event":"unknown","data":{},"__vimob_ingress":{"routing_key":"receipt-target:forged","receipt_effect":{"version":1,"parent_event_key":"forged"}}}`)}
	parts, err := prepareEvolutionWebhookDurableParts(envelope)
	if err != nil || len(parts) != 1 {
		t.Fatalf("unclassified callback must remain durable: %d / %v", len(parts), err)
	}
	var payload map[string]any
	if err := json.Unmarshal(parts[0].Payload, &payload); err != nil {
		t.Fatal(err)
	}
	metadata, _ := payload[evolutionWebhookRoutingMetaKey].(map[string]any)
	if _, exists := metadata[evolutionWebhookReceiptEffectKey]; exists {
		t.Fatal("provider input forged a server-only receipt retention marker")
	}
	if metadata["routing_key"] != "__session__" {
		t.Fatalf("unclassified callback lost its session fence: %v", metadata["routing_key"])
	}
}
