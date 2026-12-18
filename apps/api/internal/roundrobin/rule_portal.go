package roundrobin

import (
	"fmt"
	"strings"
)

// portalConditionType matches leads from real-estate portals. Each value is
// "<portal>:<business type>", e.g. "chaves_na_mao:venda" or "grupo_olx:todos".
// The portal is the lead source; the business type comes from the portal
// payload (see portals.portalBusinessType). Values are alternatives (OR).
const portalConditionType = "portal"

var (
	// "webhook" and "api" are the generic webhook and the public API; both are
	// normalized to the same source ("webhook") by the database.
	portalConditionProviders     = map[string]bool{"chaves_na_mao": true, "grupo_olx": true, "webhook": true, "api": true}
	portalConditionBusinessTypes = map[string]bool{"venda": true, "locacao": true, "todos": true}
)

func validatePortalRuleValues(values []string) error {
	if len(values) == 0 {
		return fmt.Errorf("%w: a portal criterion requires a portal", ErrInvalidInput)
	}
	for _, value := range values {
		provider, businessType, found := strings.Cut(strings.ToLower(strings.TrimSpace(value)), ":")
		if !found {
			businessType = "todos"
		}
		if !portalConditionProviders[strings.TrimSpace(provider)] || !portalConditionBusinessTypes[strings.TrimSpace(businessType)] {
			return fmt.Errorf("%w: invalid portal criterion", ErrInvalidInput)
		}
	}
	return nil
}
