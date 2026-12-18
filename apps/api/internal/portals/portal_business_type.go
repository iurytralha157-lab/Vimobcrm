package portals

import "strings"

// Business types used by the "portal" distribution queue condition.
const (
	portalBusinessTypeSale = "venda"
	portalBusinessTypeRent = "locacao"
)

// portalBusinessType maps what each portal sends to "venda", "locacao" or "".
//   - Chaves na Mão ad.purpose: "Venda", "Locação" or "Venda/Locação".
//   - Canal Pro (Grupo OLX) transactionType: "SELL" or "RENT"; financing and
//     MCMV leads send nothing.
//
// An ad offered for both sale and rent counts as a sale (owner's decision of
// 18/12/2026): the sales team can hand the client over if they want to rent.
func portalBusinessType(value string) string {
	normalized := strings.ToLower(strings.TrimSpace(value))
	normalized = strings.NewReplacer("ç", "c", "ã", "a", "á", "a", "â", "a").Replace(normalized)
	if normalized == "" {
		return ""
	}
	if strings.Contains(normalized, "venda") || strings.Contains(normalized, "sell") ||
		strings.Contains(normalized, "sale") || strings.Contains(normalized, "compra") {
		return portalBusinessTypeSale
	}
	if strings.Contains(normalized, "loca") || strings.Contains(normalized, "rent") ||
		strings.Contains(normalized, "alug") {
		return portalBusinessTypeRent
	}
	return ""
}
