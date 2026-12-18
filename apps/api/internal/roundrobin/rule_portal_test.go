package roundrobin

import "testing"

func TestValidatePortalRuleValues(t *testing.T) {
	for _, valid := range [][]string{
		{"chaves_na_mao:venda"},
		{"chaves_na_mao:locacao", "grupo_olx:todos"},
		{"grupo_olx"},
		{"webhook:locacao", "api:venda"},
	} {
		if err := validatePortalRuleValues(valid); err != nil {
			t.Errorf("%v should be valid: %v", valid, err)
		}
	}
	for _, invalid := range [][]string{
		nil,
		{"zap:venda"},
		{"chaves_na_mao:lancamento"},
		{"chaves_na_mao:venda:extra"},
	} {
		if err := validatePortalRuleValues(invalid); err == nil {
			t.Errorf("%v should be invalid", invalid)
		}
	}
}
