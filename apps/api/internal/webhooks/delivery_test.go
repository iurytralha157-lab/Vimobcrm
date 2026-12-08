package webhooks

import (
	"context"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestValidateOutgoingWebhookURLRejectsSSRFPrimitives(t *testing.T) {
	for _, rawURL := range []string{
		"http://example.com/hook",
		"https://localhost/hook",
		"https://service.local/hook",
		"https://127.0.0.1/hook",
		"https://10.0.0.1/hook",
		"https://100.64.0.1/hook",
		"https://192.0.2.1/hook",
		"https://[2001:db8::1]/hook",
		"https://user:password@example.com/hook",
	} {
		if _, err := validateOutgoingWebhookURL(rawURL); err == nil {
			t.Fatalf("expected URL %q to be rejected", rawURL)
		}
	}
	if _, err := validateOutgoingWebhookURL("https://hooks.example.com/vimob"); err != nil {
		t.Fatalf("public HTTPS URL rejected: %v", err)
	}
}

func TestOutgoingWebhookEventsAreAllowlistedAndUnique(t *testing.T) {
	events, err := normalizeOutgoingWebhookEvents([]string{" lead.created ", "lead.reentered"})
	if err != nil || len(events) != 2 || events[0] != "lead.created" {
		t.Fatalf("normalized events = %#v, %v", events, err)
	}
	for _, events := range [][]string{
		nil,
		{"lead.updated"},
		{"lead.created", "lead.created"},
	} {
		if _, err := normalizeOutgoingWebhookEvents(events); err == nil {
			t.Fatalf("expected events %#v to be rejected", events)
		}
	}
}

func TestWebhookSignatureCoversTimestampAndBody(t *testing.T) {
	first := webhookSignature("01234567890123456789012345678901", "1700000000", []byte(`{"ok":true}`))
	if first == webhookSignature("01234567890123456789012345678901", "1700000001", []byte(`{"ok":true}`)) {
		t.Fatal("timestamp must be authenticated")
	}
	if first == webhookSignature("01234567890123456789012345678901", "1700000000", []byte(`{"ok":false}`)) {
		t.Fatal("payload must be authenticated")
	}
}

type webhookTestTransport func(*http.Request) (*http.Response, error)

func (transport webhookTestTransport) RoundTrip(request *http.Request) (*http.Response, error) {
	return transport(request)
}

func TestWebhookRetrySignsOriginalDestinationAndPayload(t *testing.T) {
	delivery := webhookDelivery{
		ID: "synthetic-delivery", EventKey: "synthetic-event", EventType: "lead.created",
		TargetURL:     "https://signed-webhook.example.invalid/original",
		SigningSecret: "synthetic-signing-key-for-unit-tests",
		Payload:       []byte(`{"lead":"synthetic"}`),
	}
	var requests int
	client := &http.Client{Transport: webhookTestTransport(func(request *http.Request) (*http.Response, error) {
		requests++
		body, err := io.ReadAll(request.Body)
		if err != nil {
			t.Fatal(err)
		}
		if request.Method != http.MethodPost || request.URL.String() != delivery.TargetURL ||
			string(body) != string(delivery.Payload) || request.Header.Get("X-Vimob-Delivery") != delivery.ID ||
			request.Header.Get("X-Vimob-Event") != delivery.EventType || request.Header.Get("Idempotency-Key") != delivery.EventKey {
			t.Fatal("retry diverged from the authorized delivery")
		}
		timestamp := request.Header.Get("X-Vimob-Timestamp")
		if timestamp == "" || request.Header.Get("X-Vimob-Signature") != webhookSignature(delivery.SigningSecret, timestamp, body) {
			t.Fatal("request must authenticate the original payload")
		}
		statusCode := http.StatusNoContent
		if requests == 1 {
			statusCode = http.StatusServiceUnavailable
		}
		return &http.Response{StatusCode: statusCode, Body: io.NopCloser(strings.NewReader(""))}, nil
	})}

	if statusCode, err := deliverWebhook(context.Background(), client, delivery); statusCode != http.StatusServiceUnavailable || err == nil {
		t.Fatalf("first delivery = %d, %v", statusCode, err)
	}
	delivery.Attempts++
	if statusCode, err := deliverWebhook(context.Background(), client, delivery); statusCode != http.StatusNoContent || err != nil {
		t.Fatalf("retry delivery = %d, %v", statusCode, err)
	}
	if requests != 2 {
		t.Fatalf("requests = %d, want 2", requests)
	}
}

func TestWebhookDeliveryRetriesOnlyTransientFailures(t *testing.T) {
	for _, status := range []int{0, 408, 425, 429, 500, 503} {
		if !webhookDeliveryShouldRetry(status) {
			t.Fatalf("HTTP %d should be retryable", status)
		}
	}
	for _, status := range []int{301, 400, 401, 403, 404, 409, 410, 422, 700} {
		if webhookDeliveryShouldRetry(status) {
			t.Fatalf("HTTP %d should be terminal", status)
		}
	}
}
