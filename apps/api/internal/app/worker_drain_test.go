package app

import (
	"context"
	"reflect"
	"testing"
)

func TestWorkerDrainReportsAllRemainingNamesAfterCommonDeadline(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	closed := make(chan struct{})
	close(closed)
	workers := []workerExit{
		{"meta_webhook", make(chan struct{})},
		{"whatsapp_outbox", closed},
		{"disabled", nil},
		{"property_publications", make(chan struct{})},
	}
	if got, want := awaitWorkerDrain(ctx, workers), []string{"meta_webhook", "property_publications"}; !reflect.DeepEqual(got, want) {
		t.Fatalf("workers pending at common deadline = %v, want %v", got, want)
	}
}
