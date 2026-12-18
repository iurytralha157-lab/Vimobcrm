package webhooks

import "testing"

func TestParseIntakeMoney(t *testing.T) {
	cases := map[string]float64{
		"350000":           350000,
		"350000.5":         350000.5,
		"350.000":          350000,
		"350.000,50":       350000.5,
		"R$ 1.250.000":     1250000,
		"350,000.50":       350000.5,
		"1500,5":           1500.5,
		"1,500,000":        1500000,
		"R$\u00a05.000,00": 5000,
	}
	for raw, want := range cases {
		got, ok := parseIntakeMoney(raw)
		if !ok || got != want {
			t.Errorf("parseIntakeMoney(%q) = %v, %v; want %v", raw, got, ok, want)
		}
	}
	for _, raw := range []string{"", "abc", "-10", "999999999999999999"} {
		if _, ok := parseIntakeMoney(raw); ok {
			t.Errorf("parseIntakeMoney(%q) should be ignored", raw)
		}
	}
}

func TestFormatIntakeBRL(t *testing.T) {
	cases := map[float64]string{
		5000:      "R$\u00a05.000,00",
		1234567.8: "R$\u00a01.234.567,80",
		0.5:       "R$\u00a00,50",
		999:       "R$\u00a0999,00",
	}
	for value, want := range cases {
		if got := formatIntakeBRL(value); got != want {
			t.Errorf("formatIntakeBRL(%v) = %q; want %q", value, got, want)
		}
	}
}

func TestNormalizeIntakeBusinessType(t *testing.T) {
	cases := map[string]string{
		"Venda": "venda", "SELL": "venda", "compra": "venda", "Venda/Locação": "venda",
		"Locação": "locacao", "rent": "locacao", "aluguel": "locacao",
		"": "", "permuta": "",
	}
	for raw, want := range cases {
		if got := normalizeIntakeBusinessType(raw); got != want {
			t.Errorf("normalizeIntakeBusinessType(%q) = %q; want %q", raw, got, want)
		}
	}
}

func TestReadIntakeLeadExtrasUsesMappingAndAliases(t *testing.T) {
	webhook := incomingWebhook{FieldMapping: map[string]string{"cpf": "documento_cliente", "business_type": "interesse"}}
	extras := readIntakeLeadExtras(webhook, map[string]any{
		"documento_cliente": "123.456.789-09",
		"interesse":         "Aluguel",
		"renda":             float64(8500),
		"valor":             "R$ 450.000,00",
		"cidade":            " Curitiba ",
		"uf":                "pr",
		"bairro":            "Batel",
		"custom_fields":     map[string]any{"placa": "ABC1D23", "cota": float64(12)},
	})
	if extras.CPF == nil || *extras.CPF != "12345678909" {
		t.Fatalf("cpf = %v", extras.CPF)
	}
	if extras.BusinessType == nil || *extras.BusinessType != "locacao" || extras.RawBusiness == nil || *extras.RawBusiness != "Aluguel" {
		t.Fatalf("business type = %v / %v", extras.BusinessType, extras.RawBusiness)
	}
	if extras.Income == nil || *extras.Income != "R$\u00a08.500,00" {
		t.Fatalf("income = %v", extras.Income)
	}
	if extras.InterestValue == nil || *extras.InterestValue != 450000 {
		t.Fatalf("interest value = %v", extras.InterestValue)
	}
	if extras.City == nil || *extras.City != "Curitiba" || extras.State == nil || *extras.State != "PR" || extras.Neighborhood == nil {
		t.Fatalf("location = %v %v %v", extras.City, extras.State, extras.Neighborhood)
	}
	if extras.CustomFields["placa"] != "ABC1D23" || extras.CustomFields["cota"] != "12" {
		t.Fatalf("custom fields = %v", extras.CustomFields)
	}
}

func TestReadIntakeLeadExtrasIgnoresBadValues(t *testing.T) {
	extras := readIntakeLeadExtras(incomingWebhook{}, map[string]any{
		"cpf":   "123",
		"renda": "não sei",
		"uf":    "Paraná",
	})
	if extras.CPF != nil || extras.Income != nil || extras.State != nil {
		t.Fatalf("bad values should be ignored: %+v", extras)
	}
}

func TestReadIntakeCustomFieldsFromPublicAPI(t *testing.T) {
	fields := readIntakeCustomFields(map[string]any{"custom_fields": map[string]string{"placa": "XYZ"}})
	if fields["placa"] != "XYZ" {
		t.Fatalf("fields = %v", fields)
	}
}

func TestClearsValue(t *testing.T) {
	empty, blank, set := "", "  ", "x"
	if !clearsValue(&empty) || !clearsValue(&blank) || clearsValue(&set) || clearsValue(nil) {
		t.Fatal("clearsValue should be true only for a sent empty value")
	}
}
