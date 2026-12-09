package leads

import (
	"errors"
	"strings"
	"testing"
)

func TestNormalizeLeadCustomFieldValues(t *testing.T) {
	allowed := map[string]struct{}{"placa": {}, "chassi": {}, "modelo": {}}

	set, unset, err := normalizeLeadCustomFieldValues(map[string]string{"placa": "  TLH9578 ", "chassi": "   "}, allowed)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(set) != 1 || set["placa"] != "TLH9578" {
		t.Fatalf("set = %#v, want only the trimmed plate", set)
	}
	if len(unset) != 1 || unset[0] != "chassi" {
		t.Fatalf("unset = %#v, want the emptied chassis", unset)
	}

	if _, _, err := normalizeLeadCustomFieldValues(map[string]string{"cor": "azul"}, allowed); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("unknown key error = %v, want ErrInvalidInput", err)
	}
	long := strings.Repeat("a", maxLeadCustomFieldValueLength+1)
	if _, _, err := normalizeLeadCustomFieldValues(map[string]string{"modelo": long}, allowed); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("long value error = %v, want ErrInvalidInput", err)
	}
}

func TestDecodeLeadCustomFieldValuesKeepsOnlyText(t *testing.T) {
	values, err := decodeLeadCustomFieldValues(`{"placa":"TLH9578","antigo":3}`)
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(values.Values) != 1 || values.Values["placa"] != "TLH9578" {
		t.Fatalf("values = %#v, want only the text entry", values.Values)
	}
}
