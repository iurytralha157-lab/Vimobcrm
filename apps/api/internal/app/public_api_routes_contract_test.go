package app

import (
	"os"
	"strings"
	"testing"
)

func TestPublicAPIManagementRoutesRequireTheAPIModule(t *testing.T) {
	sourceBytes, err := os.ReadFile("routes.go")
	if err != nil {
		t.Fatalf("read routes.go: %v", err)
	}
	source := string(sourceBytes)
	for _, route := range []string{
		`"GET /v1/settings/api-keys", withModulePermission("api", permissions.SettingsIntegrations`,
		`"POST /v1/settings/api-keys", withActiveModulePermission("api", permissions.SettingsIntegrations`,
		`"DELETE /v1/settings/api-keys/{id}", withActiveModulePermission("api", permissions.SettingsIntegrations`,
	} {
		if !strings.Contains(source, route) {
			t.Fatalf("API key management route is not module-gated: %s", route)
		}
	}
	if !strings.Contains(source, `"POST /v1/public/api/leads", http.HandlerFunc(publicAPIHandler.CreateLead)`) {
		t.Fatal("public lead API route is missing or accidentally authenticated as a CRM session route")
	}
}

func TestPublicAPIReadAndPropertyRoutesAreScoped(t *testing.T) {
	sourceBytes, err := os.ReadFile("routes.go")
	if err != nil {
		t.Fatalf("read routes.go: %v", err)
	}
	for _, line := range strings.Split(string(sourceBytes), "\n") {
		if !strings.Contains(line, `"/v1/public/api/`) && !strings.Contains(line, ` /v1/public/api/`) {
			continue
		}
		if strings.Contains(line, `"POST /v1/public/api/leads"`) {
			continue
		}
		if !strings.Contains(line, "publicAPIHandler.Scoped(publicapi.Scope") && !strings.Contains(line, "publicPropertyRoute(publicapi.Scope") {
			t.Fatalf("public API route without an API key scope: %s", strings.TrimSpace(line))
		}
		if strings.Contains(line, "publicPropertyRoute(publicapi.ScopePropertiesRead") && strings.Contains(line, "propertiesHandler.Create") {
			t.Fatalf("property creation must need properties:write: %s", strings.TrimSpace(line))
		}
	}
}
