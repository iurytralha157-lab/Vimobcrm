package leads

import (
	"encoding/json"
	"net/url"
	"strings"
	"testing"
	"time"
)

func TestContactExportIdentityKeepsOnlyAuthorizedProjection(t *testing.T) {
	generated := time.Date(2026, 12, 1, 15, 0, 0, 0, time.UTC)
	context := strings.Repeat("synthetic-metadata", 512)
	contact := Contact{
		ID: "00000000-0000-4000-8000-000000000001", Name: "Ação São Paulo",
		CreatedAt: generated, UpdatedAt: generated, Tags: []ContactTag{},
		MetadataJSON: &context, MetaRawPayloadJSON: &context,
	}
	page := ContactPageResponse{Data: []Contact{contact}, Total: 1, Page: 1, Limit: 500, ExportVersion: strings.Repeat("a", 64)}
	full, err := json.Marshal(page)
	if err != nil {
		t.Fatal(err)
	}
	page.identityOnly = true
	projected, err := json.Marshal(page)
	if err != nil {
		t.Fatal(err)
	}
	if len(projected) >= len(full)/4 || strings.Contains(string(projected), "synthetic-metadata") {
		t.Fatal("identity projection did not reduce the page or omit unselected sources")
	}
	var result struct {
		Data          []contactExportIdentity `json:"data"`
		Total         int64                   `json:"total"`
		ExportVersion string                  `json:"exportVersion"`
	}
	if err := json.Unmarshal(projected, &result); err != nil || len(result.Data) != 1 || result.Total != 1 ||
		result.ExportVersion != page.ExportVersion || result.Data[0].Name != contact.Name ||
		!result.Data[0].CreatedAt.Equal(generated) || result.Data[0].Tags == nil {
		t.Fatalf("projected data does not satisfy the export-page contract: %s", projected)
	}
	t.Logf("synthetic one-row response reduced from %d to %d bytes", len(full), len(projected))
}

func TestContactExportIdentityRejectsNonExportModes(t *testing.T) {
	query := url.Values{"mode": {"export"}, "responseMode": {"page"}, "sortBy": {"created_at"}, "exportProjection": {"identity"}}
	filter, err := ParseContactListFilter(query)
	if err != nil || filter.ExportProjection != "identity" {
		t.Fatalf("valid identity projection was rejected: %v", err)
	}
	for _, mode := range []string{"full", "compact"} {
		query.Set("mode", mode)
		if _, err := ParseContactListFilter(query); err == nil {
			t.Fatalf("mode %q accepted the export-only projection", mode)
		}
	}
}
