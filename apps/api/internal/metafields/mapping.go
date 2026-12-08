package metafields

import (
	"maps"
	"slices"
	"strings"
)

type Conflict struct {
	Target string   `json:"target"`
	Fields []string `json:"fields"`
}

type ConflictError struct {
	Conflicts []Conflict
}

func (err *ConflictError) Error() string {
	return "Meta form field mapping conflicts"
}

type rule struct {
	target   string
	aliases  []string
	conflict bool
}

func Key(value string) string {
	return strings.ToLower(strings.TrimSpace(value))
}

func Singular(target string) bool {
	switch target {
	case "name", "email", "phone", "message", "cargo", "empresa", "cidade", "bairro":
		return true
	default:
		return false
	}
}

// Resolve applies the form's overrides by source, including explicit ignores.
func Resolve(integration, form map[string]string) (map[string]string, []Conflict) {
	effective := normalize(integration)
	maps.Copy(effective, normalize(form))

	targets := make(map[string]string, len(effective))
	byTarget := map[string][]string{}
	var conflicts []Conflict
	for _, field := range slices.Sorted(maps.Keys(effective)) {
		resolved := effective[field]
		if resolved.conflict {
			conflicts = append(conflicts, Conflict{Target: "source", Fields: resolved.aliases})
		}
		targets[field] = resolved.target
		if Singular(resolved.target) {
			byTarget[resolved.target] = append(byTarget[resolved.target], field)
		}
	}
	for _, target := range slices.Sorted(maps.Keys(byTarget)) {
		if fields := byTarget[target]; len(fields) > 1 {
			conflicts = append(conflicts, Conflict{Target: target, Fields: fields})
		}
	}
	return targets, conflicts
}

func normalize(mapping map[string]string) map[string]rule {
	normalized := make(map[string]rule, len(mapping))
	for _, alias := range slices.Sorted(maps.Keys(mapping)) {
		field := Key(alias)
		if field == "" {
			continue
		}
		target := Key(mapping[alias])
		if target == "" {
			target = "_ignore"
		}
		previous, found := normalized[field]
		switch {
		case !found:
			normalized[field] = rule{target: target, aliases: []string{alias}}
		default:
			previous.aliases = append(previous.aliases, alias)
			if previous.target != target {
				previous.target = "_ignore"
				previous.conflict = true
			}
			normalized[field] = previous
		}
	}
	return normalized
}

// CanonicalTarget identifies standard provider fields before legacy heuristics.
func CanonicalTarget(field string) string {
	switch field {
	case "full_name", "name", "nome", "nome_completo", "first_name", "primeiro_nome":
		return "name"
	case "email", "e-mail":
		return "email"
	case "phone_number", "phone", "telefone", "whatsapp":
		return "phone"
	default:
		return ""
	}
}
