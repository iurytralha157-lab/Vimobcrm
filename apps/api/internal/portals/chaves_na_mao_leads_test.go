package portals

import (
	"encoding/base64"
	"errors"
	"testing"
)

func chavesBasic(email, token string) string {
	return "Basic " + base64.StdEncoding.EncodeToString([]byte(email+":"+token))
}

func TestValidChavesNaMaoLeadAuthorization(t *testing.T) {
	hash := hashChavesNaMaoLeadToken("abc123xyz789")
	cases := []struct {
		name   string
		header string
		email  string
		hash   string
		want   bool
	}{
		{"valid", chavesBasic("cliente@exemplo.com", "abc123xyz789"), "cliente@exemplo.com", hash, true},
		{"email case", chavesBasic("Cliente@Exemplo.com", "abc123xyz789"), "cliente@exemplo.com", hash, true},
		{"lowercase scheme", "basic " + base64.StdEncoding.EncodeToString([]byte("cliente@exemplo.com:abc123xyz789")), "cliente@exemplo.com", hash, true},
		{"wrong token", chavesBasic("cliente@exemplo.com", "outro"), "cliente@exemplo.com", hash, false},
		{"wrong email", chavesBasic("outro@exemplo.com", "abc123xyz789"), "cliente@exemplo.com", hash, false},
		{"no stored token", chavesBasic("cliente@exemplo.com", "abc123xyz789"), "cliente@exemplo.com", "", false},
		{"no stored email", chavesBasic("cliente@exemplo.com", "abc123xyz789"), "", hash, false},
		{"no header", "", "cliente@exemplo.com", hash, false},
		{"bearer", "Bearer abc", "cliente@exemplo.com", hash, false},
		{"bad base64", "Basic !!!", "cliente@exemplo.com", hash, false},
		{"no colon", "Basic " + base64.StdEncoding.EncodeToString([]byte("cliente@exemplo.com")), "cliente@exemplo.com", hash, false},
	}
	for _, tc := range cases {
		if got := validChavesNaMaoLeadAuthorization(tc.header, tc.email, tc.hash); got != tc.want {
			t.Errorf("%s: got %v want %v", tc.name, got, tc.want)
		}
	}
}

// Payload copied from the official example (lead-documentation/api/imoveis.md).
const chavesOfficialRealtyLead = `{
  "id": "12345",
  "name": "Maria da Silva",
  "email": "maria.silva@email.com",
  "phone": "11988776655",
  "message": "Olá, tenho interesse neste imóvel. Gostaria de agendar uma visita.",
  "createdAt": "2025-11-06 14:30:00",
  "sendAt": "2025-11-06 14:30:05",
  "segment": "REALTY",
  "proposeTypeName": "Formulário WhatsApp",
  "ad": {
    "id": "98765",
    "title": "Apartamento 3 Quartos com Suíte - Jardim Paulista",
    "reference": "IMOB-2024-045",
    "realtyType": "Apartamento",
    "purpose": "Venda",
    "url": "https://www.chavesnamao.com.br/imovel/98765",
    "value": 850000.00
  },
  "client": {
    "name": "Imóveis Premium Ltda",
    "tradeName": "Premium Imóveis",
    "document": "98.765.432/0001-10"
  }
}`

func TestParseChavesNaMaoLeadOfficialExample(t *testing.T) {
	lead, err := parseChavesNaMaoLead([]byte(chavesOfficialRealtyLead))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if lead.ID != "12345" || lead.Name != "Maria da Silva" || lead.Email != "maria.silva@email.com" {
		t.Fatalf("contact fields: %+v", lead)
	}
	if lead.Phone != "11988776655" {
		t.Fatalf("phone: %q", lead.Phone)
	}
	if lead.AdReference != "IMOB-2024-045" || lead.AdID != "98765" || lead.AdPurpose != "Venda" {
		t.Fatalf("ad fields: %+v", lead)
	}
	if lead.ProposeTypeName != "Formulário WhatsApp" {
		t.Fatalf("propose type: %q", lead.ProposeTypeName)
	}
	if lead.OccurredAt != "2025-11-06T17:30:00Z" {
		t.Fatalf("occurred at: %q", lead.OccurredAt)
	}
	if lead.ClientDocument != "98.765.432/0001-10" {
		t.Fatalf("client document: %q", lead.ClientDocument)
	}
}

func TestParseChavesNaMaoLeadRejectsInvalid(t *testing.T) {
	cases := map[string]string{
		"not json":     `nope`,
		"no id":        `{"name":"A","phone":"11999999999","segment":"REALTY"}`,
		"vehicle":      `{"id":"1","phone":"11999999999","segment":"VEHICLE"}`,
		"no contact":   `{"id":"1","name":"A","segment":"REALTY"}`,
		"empty object": `{}`,
	}
	for name, payload := range cases {
		if _, err := parseChavesNaMaoLead([]byte(payload)); !errors.Is(err, ErrInvalidInput) {
			t.Errorf("%s: expected ErrInvalidInput, got %v", name, err)
		}
	}
}

func TestParseChavesNaMaoLeadNullMessageAndNumericID(t *testing.T) {
	lead, err := parseChavesNaMaoLead([]byte(`{"id":777,"name":"B","phone":"+55 (41) 99266-8447","message":null,"segment":"REALTY","ad":{"reference":null}}`))
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if lead.ID != "777" || lead.Message != "" || lead.AdReference != "" {
		t.Fatalf("unexpected: %+v", lead)
	}
	if lead.Phone != "41992668447" {
		t.Fatalf("phone: %q", lead.Phone)
	}
}

func TestNormalizeChavesNaMaoLeadToken(t *testing.T) {
	if _, err := normalizeChavesNaMaoLeadToken(" abc "); err != nil {
		t.Fatalf("valid token rejected: %v", err)
	}
	for _, bad := range []string{"", "a:b", "a b", "a\nb"} {
		if _, err := normalizeChavesNaMaoLeadToken(bad); !errors.Is(err, ErrInvalidInput) {
			t.Errorf("token %q should be rejected", bad)
		}
	}
}

func TestNormalizeChavesNaMaoSettingsKeepsAccountEmail(t *testing.T) {
	settings, err := normalizeChavesNaMaoSettings(map[string]any{
		"contact_name":              "Jardel",
		chavesNaMaoLeadEmailSetting: " Conta@Exemplo.com ",
		"unknown":                   "x",
	}, false)
	if err != nil {
		t.Fatalf("normalize: %v", err)
	}
	if settings[chavesNaMaoLeadEmailSetting] != "conta@exemplo.com" || settings["contact_name"] != "Jardel" {
		t.Fatalf("unexpected settings: %#v", settings)
	}
	if _, ok := settings["unknown"]; ok {
		t.Fatalf("unknown key kept")
	}
	if _, err := normalizeChavesNaMaoSettings(map[string]any{chavesNaMaoLeadEmailSetting: "not-an-email"}, true); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("invalid email accepted: %v", err)
	}
}

func TestNormalizeChavesNaMaoAccountData(t *testing.T) {
	settings, err := normalizeChavesNaMaoSettings(map[string]any{
		chavesNaMaoCompanySetting:  " Imobiliária Exemplo LTDA ",
		chavesNaMaoDocumentSetting: "12.345.678/0001-90",
	}, true)
	if err != nil {
		t.Fatalf("expected valid account data, got %v", err)
	}
	if settings[chavesNaMaoCompanySetting] != "Imobiliária Exemplo LTDA" || settings[chavesNaMaoDocumentSetting] != "12.345.678/0001-90" {
		t.Fatalf("unexpected settings %#v", settings)
	}
	for _, document := range []string{"123", "123.456.789-0a", "1234567890123456"} {
		if _, err := normalizeChavesNaMaoSettings(map[string]any{chavesNaMaoDocumentSetting: document}, true); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("document %q should be rejected, got %v", document, err)
		}
	}
	if _, err := normalizeChavesNaMaoSettings(map[string]any{chavesNaMaoDocumentSetting: "123.456.789-01"}, true); err != nil {
		t.Fatalf("CPF should be accepted, got %v", err)
	}
	lenient, err := normalizeChavesNaMaoSettings(map[string]any{chavesNaMaoDocumentSetting: "bad"}, false)
	if err != nil || lenient[chavesNaMaoDocumentSetting] != nil {
		t.Fatalf("lenient decode should drop bad stored values, got %#v %v", lenient, err)
	}
}
