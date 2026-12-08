package ai

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"os"
	"slices"
	"strings"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestSettingsAIOnlyLeadContextNeverLoadsPropertyCandidates(t *testing.T) {
	repo := Repository{}
	contextData, err := repo.LoadLeadContext(context.Background(), tenant.Context{
		OrganizationID: "10000000-0000-4000-8000-000000000001",
		UserID:         "20000000-0000-4000-8000-000000000001",
		MemberRole:     "user",
		Permissions:    []string{permissions.SettingsAI},
	}, "", "procure um apartamento")
	if err != nil {
		t.Fatalf("load settings-only context: %v", err)
	}
	if len(contextData.Properties) != 0 {
		t.Fatalf("settings-only context received property candidates: %#v", contextData.Properties)
	}
}

func TestAIGenerateSerializesExactlyTheScopedPropertyCandidates(t *testing.T) {
	captured := make(chan map[string]any, 1)
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		var payload map[string]any
		if err := json.NewDecoder(r.Body).Decode(&payload); err != nil {
			http.Error(w, err.Error(), http.StatusBadRequest)
			return
		}
		captured <- payload
		w.Header().Set("Content-Type", "application/json")
		_ = json.NewEncoder(w).Encode(map[string]any{
			"id": "response-1", "output_text": "ok",
			"usage": map[string]int{"input_tokens": 12, "output_tokens": 5},
		})
	}))
	defer server.Close()

	service := NewService(Repository{}, Config{
		OpenAIAPIKey:  "test-key",
		OpenAIBaseURL: server.URL,
		DefaultModel:  "test-model",
	})
	visible := []map[string]any{
		{"id": "visible-own", "code": "OWN-1"},
		{"id": "visible-team", "code": "TEAM-1"},
	}
	_, _, _, usage, err := service.generate(
		context.Background(),
		Agent{Name: "Agente", Config: AgentConfig{Type: "triage", Model: "test-model"}},
		RunRequest{Message: "buscar imoveis"},
		LeadContext{
			Lead:       map[string]any{"name": "private-contact-marker", "email": "private-contact-marker", "status": "qualified"},
			Activities: []map[string]any{{"description": "private-activity-marker"}},
			Properties: visible,
		},
	)
	if err != nil {
		t.Fatalf("generate response: %v", err)
	}
	outbound := <-captured
	input, ok := outbound["input"].(string)
	if !ok {
		t.Fatalf("OpenAI input is not a string: %#v", outbound["input"])
	}
	var modelContext struct {
		CandidateProperties []map[string]any `json:"candidateProperties"`
	}
	if err := json.Unmarshal([]byte(input), &modelContext); err != nil {
		t.Fatalf("decode model input: %v", err)
	}
	gotCodes := []string{}
	for _, property := range modelContext.CandidateProperties {
		gotCodes = append(gotCodes, property["code"].(string))
	}
	if !slices.Equal(gotCodes, []string{"OWN-1", "TEAM-1"}) {
		t.Fatalf("model candidate codes = %#v", gotCodes)
	}
	for _, marker := range []string{"private-contact-marker", "private-activity-marker", "visible-own", "visible-team", "invisible-outsider"} {
		if strings.Contains(input, marker) {
			t.Fatal("model input contains an internal identifier or nonessential CRM content")
		}
	}
	if outbound["store"] != false || outbound["max_output_tokens"] != float64(maxProviderOutputTokens) {
		t.Fatal("provider request is missing storage and output settings")
	}
	if usage == nil || usage.InputTokens != 12 || usage.OutputTokens != 5 {
		t.Fatalf("incorrect provider usage: %#v", usage)
	}
}

func TestAIGenerateRejectsOversizedProviderRequestBeforeCall(t *testing.T) {
	service := NewService(Repository{}, Config{OpenAIAPIKey: "synthetic-key", OpenAIBaseURL: "http://127.0.0.1:1"})
	_, _, _, _, err := service.generate(context.Background(), Agent{Config: AgentConfig{
		Prompt: strings.Repeat("x", maxProviderRequestBytes),
	}}, RunRequest{Message: "ajude a avaliar imóveis"}, LeadContext{})
	if err != ErrProviderInputTooLarge {
		t.Fatalf("generate error = %v, want local input-budget rejection", err)
	}
}

func TestAIRunToolsUsedSharesTheScopedLeadContextPropertySet(t *testing.T) {
	raw, err := os.ReadFile("service.go")
	if err != nil {
		t.Fatalf("read service source: %v", err)
	}
	source := string(raw)
	start := strings.Index(source, "func (service Service) Run(")
	end := strings.Index(source, "func (service Service) generate(")
	if start < 0 || end <= start {
		t.Fatal("could not isolate AI Run service method")
	}
	run := source[start:end]
	for _, required := range []string{
		`"properties": len(contextData.Properties)`,
		`ToolResult{Name: "searchProperties", Data: contextData.Properties}`,
		`service.generate(ctx, selected, request, contextData)`,
	} {
		if !strings.Contains(run, required) {
			t.Fatalf("AI Run output bypasses the scoped lead context contract %q: %s", required, run)
		}
	}
	if strings.Contains(run, "repo.searchProperties") {
		t.Fatal("AI service performs an unscoped property search outside LoadLeadContext")
	}
}
