package meta

import (
	"context"
	"errors"
	"testing"
	"time"
)

func TestMetaWebhookItemScheduleKeepsMixedProgressAndOwnerScoped(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	done := settleWebhookItem(webhookItemOutcome{}, "processed", "", "owner-a", now, now)
	wait := settleWebhookItem(webhookItemOutcome{}, "skipped", itemReasonRouteMissing, "", now, now)
	bad := settleWebhookItem(webhookItemOutcome{}, "failed", itemReasonInvalid, "", now, now)
	retry := settleWebhookItem(webhookItemOutcome{}, "failed", itemReasonTemporary, "owner-a", now, now)
	receipt := summarizeWebhookItems([]webhookItemOutcome{done, wait, bad, retry})
	if receipt.Status != "deferred" || receipt.Organization != "" || receipt.Reason != itemReasonRouteMissing ||
		receipt.DueAt == nil || !receipt.DueAt.Equal(now.Add(30*time.Second)) {
		t.Fatalf("mixed receipt did not keep the first item deadline scoped: %+v", receipt)
	}
	for _, outcome := range []webhookItemOutcome{done, wait, bad, retry} {
		if outcome.shouldProcess(now) {
			t.Fatalf("item %q should not run on an early claim", outcome.State)
		}
	}
	if !wait.shouldProcess(now.Add(30*time.Second)) || retry.shouldProcess(now.Add(30*time.Second)) || bad.shouldProcess(now.Add(webhookItemWindow)) {
		t.Fatal("item schedules did not distinguish route recovery, retry and permanent failure")
	}
	job := webhookEventJob{Outcomes: map[string]webhookItemOutcome{"lead:0": done}}
	if job.itemResponseStatus("lead:0", done) != itemDuplicate || job.itemResponseStatus("lead:1", done) != itemProcessed {
		t.Fatal("an existing successful checkpoint must not republish the original success")
	}
}

func TestMetaWebhookItemQuarantinePreservesCauseAndCannotChangeOwner(t *testing.T) {
	now := time.Date(2026, 12, 1, 12, 0, 0, 0, time.UTC)
	previous := webhookItemOutcome{Attempts: 28, Organization: "owner-a"}
	pending := settleWebhookItem(previous, "skipped", itemReasonRouteMissing, "", now, now)
	if pending.State != itemQuarantined || pending.Organization != "owner-a" || pending.DueAt != nil || pending.Reason != itemReasonRouteMissing {
		t.Fatalf("route exhaustion lost the cause or checkpoint: %+v", pending)
	}
	ctx := context.WithValue(context.Background(), webhookEventClaimContextKey{}, webhookEventClaim{ID: "fixture"})
	ctx = context.WithValue(ctx, webhookItemContextKey{}, webhookItemRun{Key: "lead:0", Previous: previous})
	if err := bindWebhookItemOrganization(ctx, nil, "owner-b"); !errors.Is(err, errWebhookItemOwnerChanged) {
		t.Fatalf("changed owner was accepted: %v", err)
	}
	changed := settleWebhookItem(previous, "failed", itemReasonOwnerChanged, "", now, now)
	if summarizeWebhookItems([]webhookItemOutcome{changed}).Organization != "" || changed.shouldProcess(now) {
		t.Fatal("item with changed owner must stay outside tenant health and automatic retry")
	}
}
