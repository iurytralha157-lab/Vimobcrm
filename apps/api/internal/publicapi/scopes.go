package publicapi

import (
	"encoding/json"
	"strings"
)

// ScopeSet lists what one API key may do. It is a bit set so Principal stays comparable.
type ScopeSet uint8

const (
	ScopeLeadsWrite ScopeSet = 1 << iota
	ScopeLeadsRead
	ScopePropertiesRead
	ScopePropertiesWrite
)

// Keys created before scopes existed (or while the column is not migrated yet) only create leads.
const LegacyScopes = ScopeLeadsWrite

var scopeNames = []struct {
	scope ScopeSet
	name  string
}{
	{ScopeLeadsWrite, "leads:write"},
	{ScopeLeadsRead, "leads:read"},
	{ScopePropertiesRead, "properties:read"},
	{ScopePropertiesWrite, "properties:write"},
}

func (set ScopeSet) Has(scope ScopeSet) bool {
	return scope != 0 && set&scope == scope
}

func (set ScopeSet) Names() []string {
	names := []string{}
	for _, item := range scopeNames {
		if set.Has(item.scope) {
			names = append(names, item.name)
		}
	}
	return names
}

func scopeByName(name string) (ScopeSet, bool) {
	name = strings.ToLower(strings.TrimSpace(name))
	for _, item := range scopeNames {
		if item.name == name {
			return item.scope, true
		}
	}
	return 0, false
}

// ParseScopes accepts the scope names stored on the key. Unknown names are ignored;
// an empty result falls back to the legacy "create leads only" behaviour.
func ParseScopes(names []string) ScopeSet {
	var set ScopeSet
	for _, name := range names {
		if scope, ok := scopeByName(name); ok {
			set |= scope
		}
	}
	if set == 0 {
		return LegacyScopes
	}
	return set
}

func parseScopesJSON(raw []byte) ScopeSet {
	var names []string
	if len(raw) == 0 || json.Unmarshal(raw, &names) != nil {
		return LegacyScopes
	}
	return ParseScopes(names)
}
