package publicapi

import (
	"encoding/json"
	"testing"
)

func TestLeadRequestExtraFields(t *testing.T) {
	var request LeadRequest
	body := `{"name":"Ana Souza","phone":"+55 41 99999-0000","cpf":"123.456.789-09","income":8500,"interest_value":"450.000,00","business_type":"locacao","city":"Curitiba","state":"PR","neighborhood":"Batel"}`
	if err := json.Unmarshal([]byte(body), &request); err != nil {
		t.Fatal(err)
	}
	payload, err := request.Payload()
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]string{
		"cpf": "123.456.789-09", "renda": "8500", "valor_interesse": "450.000,00",
		"business_type": "locacao", "cidade": "Curitiba", "uf": "PR", "bairro": "Batel",
	}
	for key, value := range want {
		if payload[key] != value {
			t.Errorf("payload[%q] = %v; want %q", key, payload[key], value)
		}
	}
}

func TestLeadRequestRejectsLongState(t *testing.T) {
	request := LeadRequest{Name: "Ana Souza", Phone: "41999990000"}
	state := "Paraná"
	request.State = &state
	if _, err := request.Payload(); err == nil {
		t.Fatal("state longer than 2 letters should be refused")
	}
}
