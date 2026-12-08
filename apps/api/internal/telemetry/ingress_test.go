package telemetry

import (
	"encoding/json"
	"net/http"
	"strings"
	"testing"
)

func TestLegacyEventPersistsOnlyClassifiedFields(t *testing.T) {
	const marker = "private-synthetic-marker"
	const requestID = "0123456789abcdef0123456789abcdef"
	mux := http.NewServeMux()
	mux.HandleFunc("GET /v1/leads/{id}", func(http.ResponseWriter, *http.Request) {})
	handler := NewHandler(Repository{}, mux)
	errEvent := CreateErrorEventRequest{
		RequestID: requestID, Source: "api", Category: "api_request",
		Message: marker, ErrorCode: marker, HTTPStatus: 500, Method: "GET",
		Path: "/v1/leads/" + marker + "?q=" + marker, URL: "https://demo.test/#" + marker,
		Stack: marker, StackHash: marker, Fingerprint: marker, UserAgent: marker, Component: marker,
		BrowserContext: map[string]any{"notSecret": []any{marker}},
		Metadata:       map[string]any{"query": map[string]any{"anything": marker}},
	}
	input, err := errEvent.Validate(handler.resolveRoute)
	if err != nil {
		t.Fatal(err)
	}
	stored, err := json.Marshal(input)
	if err != nil {
		t.Fatal(err)
	}
	if strings.Contains(string(stored), marker) {
		t.Fatal("untrusted event content passed through to the repository input")
	}
	if input.Route != "/v1/leads/{id}" || input.RequestID != requestID || input.ErrorCode != "server_error" {
		t.Fatalf("missing classification or routing metadata: %s", stored)
	}
}
