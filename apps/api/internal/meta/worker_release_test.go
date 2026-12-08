package meta

import (
	"context"
	"errors"
	"testing"
	"time"
)

type canceledMetaClaimRepository struct {
	fakeWebhookRepository
	processStarted  chan struct{}
	releaseStarted  chan struct{}
	completeRelease chan struct{}
	releaseErr      error
}

func (repo *canceledMetaClaimRepository) ClaimPendingWebhookEvent(context.Context, time.Duration) (*webhookEventJob, error) {
	repo.claimCalls++
	return &webhookEventJob{Claim: webhookEventClaim{ID: "local-fixture", ExpiresAt: time.Now().Add(time.Minute)}}, nil
}

func (repo *canceledMetaClaimRepository) ProcessWebhookPayload(ctx context.Context, _ webhookEventJob) (WebhookResponse, error) {
	close(repo.processStarted)
	<-ctx.Done()
	return WebhookResponse{}, ctx.Err()
}

func (repo *canceledMetaClaimRepository) ReleaseWebhookEvent(ctx context.Context, _ webhookEventClaim) error {
	_, bounded := ctx.Deadline()
	if ctx.Err() != nil || !bounded {
		repo.releaseErr = errors.New("release did not receive a fresh bounded context")
	}
	close(repo.releaseStarted)
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-repo.completeRelease:
		return repo.releaseErr
	}
}

func TestMetaWebhookWorkerConfirmsExitAfterFencedShutdownRelease(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	repo := &canceledMetaClaimRepository{
		processStarted: make(chan struct{}), releaseStarted: make(chan struct{}), completeRelease: make(chan struct{}),
	}
	handler := Handler{repo: repo, wake: make(chan struct{}, 1)}
	done := handler.StartWebhookWorker(ctx, nil)
	handler.wakeWebhookWorker()
	await := func(signal <-chan struct{}, description string) {
		t.Helper()
		select {
		case <-signal:
		case <-time.After(2 * time.Second):
			t.Fatalf("worker did not %s", description)
		}
	}
	await(repo.processStarted, "start the admitted item")
	cancel()
	await(repo.releaseStarted, "start a shutdown release")
	select {
	case <-done:
		t.Fatal("worker confirmed exit before releasing the admitted claim")
	default:
	}
	close(repo.completeRelease)
	await(done, "confirm exit after release")
	if repo.releaseErr != nil || repo.finishCalls != 0 || repo.claimCalls != 1 {
		t.Fatalf("shutdown consumed an attempt, reclaimed work or missed its deadline: %v", repo.releaseErr)
	}
}

func TestMetaWebhookShutdownReleaseAllowsSecondReplicaToFinishOnce(t *testing.T) {
	ctx, database := newMetaIntakeLocalPostgres(t)
	pool := database.Pool()
	var id string
	if err := pool.QueryRow(ctx, `
		insert into public.meta_webhook_events (signature_valid, status, attempts, received_at)
		values (true, 'received', 4, '1999-03-01'::timestamptz)
		returning id::text
	`).Scan(&id); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		cleanup, cancel := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancel()
		_, _ = pool.Exec(cleanup, "delete from public.meta_webhook_events where id = $1::uuid", id)
	})

	firstReplica := NewRepository(database, Config{})
	secondReplica := NewRepository(database, Config{})
	first, err := firstReplica.ClaimPendingWebhookEvent(ctx, webhookEventLease)
	if err != nil || first == nil || first.Claim.ID != id {
		t.Fatalf("first replica did not get fixture: %v", err)
	}
	if err := firstReplica.ReleaseWebhookEvent(ctx, first.Claim); err != nil {
		t.Fatalf("release fixture claim: %v", err)
	}
	second, err := secondReplica.ClaimPendingWebhookEvent(ctx, webhookEventLease)
	if err != nil || second == nil || second.Claim.ID != id || !second.Claim.ExpiresAt.After(first.Claim.ExpiresAt) {
		t.Fatalf("second replica did not recover fixture with a fresh fence: %v", err)
	}
	if err := firstReplica.ReleaseWebhookEvent(ctx, first.Claim); !errors.Is(err, errWebhookClaimLost) {
		t.Fatalf("first replica could release the second claim: %v", err)
	}
	if err := firstReplica.FinishWebhookEvent(ctx, first.Claim, "", "processed", ""); !errors.Is(err, errWebhookClaimLost) {
		t.Fatalf("first replica could complete the second claim: %v", err)
	}
	if err := secondReplica.FinishWebhookEvent(ctx, second.Claim, "", "processed", ""); err != nil {
		t.Fatalf("finish the current claim: %v", err)
	}
	var state string
	var attempts int
	if err := pool.QueryRow(ctx, "select status, attempts from public.meta_webhook_events where id = $1::uuid", id).
		Scan(&state, &attempts); err != nil || state != "processed" || attempts != 5 {
		t.Fatalf("expected one completion and no shutdown attempt: status=%s attempts=%d err=%v", state, attempts, err)
	}
}
