package portals

import "testing"

func TestPortalBusinessType(t *testing.T) {
	for input, want := range map[string]string{
		"Venda":          "venda",
		"Locação":        "locacao",
		"LOCACAO":        "locacao",
		"Venda/Locação":  "venda",
		"SELL":           "venda",
		"RENT":           "locacao",
		"rent":           "locacao",
		"":               "",
		"LEAD_FINANCING": "",
	} {
		if got := portalBusinessType(input); got != want {
			t.Errorf("portalBusinessType(%q) = %q, want %q", input, got, want)
		}
	}
}
