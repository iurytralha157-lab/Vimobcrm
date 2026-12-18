package settings

import (
	"reflect"
	"testing"
)

func TestNormalizeAPIKeyScopes(t *testing.T) {
	scopes, ok := normalizeAPIKeyScopes(nil)
	if !ok || !reflect.DeepEqual(scopes, []string{"leads:write"}) {
		t.Fatalf("default scopes = %v", scopes)
	}
	scopes, ok = normalizeAPIKeyScopes([]string{" properties:write", "LEADS:READ", "leads:read"})
	if !ok || !reflect.DeepEqual(scopes, []string{"leads:read", "properties:write"}) {
		t.Fatalf("scopes = %v ok = %v", scopes, ok)
	}
	if _, ok := normalizeAPIKeyScopes([]string{"admin"}); ok {
		t.Fatal("unknown scope must be refused")
	}
}
