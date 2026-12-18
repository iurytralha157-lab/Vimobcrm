package webhooks

import (
	"math"
	"strconv"
	"strings"
	"unicode/utf8"
)

// Extra lead fields accepted by the generic webhook and the public API, on top
// of name, phone, e-mail and message. Each field can be renamed per webhook
// with field_mapping (key = Vimob name below, value = the client's field name).
//
// A value in the wrong format is ignored instead of refusing the lead: a lead
// from a site form is worth more than a perfect CPF. The raw payload is still
// kept in the lead entry, so nothing sent is lost.
const (
	maxIntakeMoney          = 1_000_000_000_000 // 1 trillion reais, well above any real value
	maxIntakeLocationLength = 120
	maxIntakeCustomFields   = 50
	maxIntakeCustomValue    = 500
)

type intakeLeadExtras struct {
	CPF           *string
	Income        *string // "R$ 5.000,00", the same text the lead form saves
	InterestValue *float64
	BusinessType  *string // "venda" or "locacao"
	RawBusiness   *string // what the client sent, kept in metadata.transaction_type
	City          *string
	State         *string
	Neighborhood  *string
	CustomFields  map[string]string
}

func readIntakeLeadExtras(webhook incomingWebhook, payload map[string]any) intakeLeadExtras {
	extras := intakeLeadExtras{}

	if raw := mappedPayloadValue(webhook, payload, "cpf", "cpf", "document", "documento", "cpf_cnpj"); raw != nil {
		if digits := onlyDigits(*raw); len(digits) == 11 {
			extras.CPF = &digits
		}
	}
	if income := mappedPayloadMoney(webhook, payload, "income", "income", "renda", "renda_familiar", "rendaFamiliar", "monthly_income"); income != nil {
		formatted := formatIntakeBRL(*income)
		extras.Income = &formatted
	}
	extras.InterestValue = mappedPayloadMoney(webhook, payload, "interest_value", "interest_value", "interestValue", "valor_interesse", "valor", "budget")
	if raw := mappedPayloadValue(webhook, payload, "business_type", "business_type", "businessType", "finalidade", "transaction_type", "transactionType", "purpose", "tipo_negocio"); raw != nil {
		trimmed := truncateRunes(*raw, 60)
		extras.RawBusiness = &trimmed
		if businessType := normalizeIntakeBusinessType(*raw); businessType != "" {
			extras.BusinessType = &businessType
		}
	}
	extras.City = limitedText(mappedPayloadValue(webhook, payload, "city", "city", "cidade"), maxIntakeLocationLength)
	extras.State = normalizeIntakeState(mappedPayloadValue(webhook, payload, "state", "state", "uf", "estado"))
	extras.Neighborhood = limitedText(mappedPayloadValue(webhook, payload, "neighborhood", "neighborhood", "bairro"), maxIntakeLocationLength)
	extras.CustomFields = readIntakeCustomFields(payload)
	return extras
}

// mappedPayloadValue is mappedPayloadString for values that may come as numbers.
func mappedPayloadValue(webhook incomingWebhook, payload map[string]any, target string, keys ...string) *string {
	if sourceKey := strings.TrimSpace(webhook.FieldMapping[target]); sourceKey != "" {
		if value := intakeScalarText(payload[sourceKey]); value != nil {
			return value
		}
	}
	for _, key := range keys {
		if value := intakeScalarText(payload[key]); value != nil {
			return value
		}
	}
	return nil
}

func intakeScalarText(value any) *string {
	if number, ok := value.(float64); ok {
		if math.IsNaN(number) || math.IsInf(number, 0) {
			return nil
		}
		text := strconv.FormatFloat(number, 'f', -1, 64)
		return &text
	}
	return payloadText(value)
}

func mappedPayloadMoney(webhook incomingWebhook, payload map[string]any, target string, keys ...string) *float64 {
	raw := mappedPayloadValue(webhook, payload, target, keys...)
	if raw == nil {
		return nil
	}
	value, ok := parseIntakeMoney(*raw)
	if !ok {
		return nil
	}
	return &value
}

// parseIntakeMoney reads "350000", "350000.50", "350.000,50", "R$ 350.000" and
// "350,000.50". Negative, empty or absurd values are ignored.
func parseIntakeMoney(raw string) (float64, bool) {
	cleaned := strings.Map(func(character rune) rune {
		if (character >= '0' && character <= '9') || character == '.' || character == ',' || character == '-' {
			return character
		}
		return -1
	}, raw)
	if cleaned == "" || strings.Contains(cleaned, "-") {
		return 0, false
	}
	lastDot := strings.LastIndex(cleaned, ".")
	lastComma := strings.LastIndex(cleaned, ",")
	switch {
	case lastDot >= 0 && lastComma >= 0:
		if lastComma > lastDot { // 350.000,50
			cleaned = strings.ReplaceAll(cleaned, ".", "")
			cleaned = strings.Replace(cleaned, ",", ".", 1)
		} else { // 350,000.50
			cleaned = strings.ReplaceAll(cleaned, ",", "")
		}
	case lastComma >= 0:
		// "1500,50" is a decimal comma; "1,500,000" groups thousands.
		if strings.Count(cleaned, ",") == 1 && len(cleaned)-lastComma-1 <= 2 {
			cleaned = strings.Replace(cleaned, ",", ".", 1)
		} else {
			cleaned = strings.ReplaceAll(cleaned, ",", "")
		}
	case lastDot >= 0:
		// "350.000" groups thousands (Brazilian), "350000.5" is a decimal point.
		if strings.Count(cleaned, ".") > 1 || len(cleaned)-lastDot-1 == 3 {
			cleaned = strings.ReplaceAll(cleaned, ".", "")
		}
	}
	value, err := strconv.ParseFloat(cleaned, 64)
	if err != nil || math.IsNaN(value) || math.IsInf(value, 0) || value < 0 || value > maxIntakeMoney {
		return 0, false
	}
	return math.Round(value*100) / 100, true
}

// normalizeIntakeBusinessType maps what sites send to the values used by the
// distribution queues ("venda" or "locacao"). Something offered for both counts
// as a sale, the same rule the portals follow.
func normalizeIntakeBusinessType(value string) string {
	normalized := strings.ToLower(strings.TrimSpace(value))
	normalized = strings.NewReplacer("ç", "c", "ã", "a", "á", "a", "â", "a").Replace(normalized)
	switch {
	case normalized == "":
		return ""
	case strings.Contains(normalized, "venda") || strings.Contains(normalized, "sell") ||
		strings.Contains(normalized, "sale") || strings.Contains(normalized, "compra") ||
		strings.Contains(normalized, "buy"):
		return "venda"
	case strings.Contains(normalized, "loca") || strings.Contains(normalized, "rent") ||
		strings.Contains(normalized, "alug") || strings.Contains(normalized, "lease"):
		return "locacao"
	default:
		return ""
	}
}

func normalizeIntakeState(value *string) *string {
	if value == nil {
		return nil
	}
	state := strings.ToUpper(strings.TrimSpace(*value))
	if utf8.RuneCountInString(state) != 2 {
		return nil
	}
	for _, character := range state {
		if character < 'A' || character > 'Z' {
			return nil
		}
	}
	return &state
}

// readIntakeCustomFields takes custom_fields as an object of texts. Only keys
// the organization created in its custom fields are saved (checked in the
// database), so a typo never creates a new field.
func readIntakeCustomFields(payload map[string]any) map[string]string {
	var raw map[string]any
	switch typed := payload["custom_fields"].(type) {
	case map[string]any:
		raw = typed
	case map[string]string: // the public API builds the payload in Go
		raw = make(map[string]any, len(typed))
		for key, value := range typed {
			raw[key] = value
		}
	}
	if len(raw) == 0 {
		return nil
	}
	fields := map[string]string{}
	for key, value := range raw {
		key = strings.TrimSpace(key)
		text := intakeScalarText(value)
		if key == "" || utf8.RuneCountInString(key) > 120 || text == nil {
			continue
		}
		fields[key] = truncateRunes(*text, maxIntakeCustomValue)
		if len(fields) == maxIntakeCustomFields {
			break
		}
	}
	if len(fields) == 0 {
		return nil
	}
	return fields
}

func limitedText(value *string, maxLength int) *string {
	if value == nil {
		return nil
	}
	text := truncateRunes(strings.TrimSpace(*value), maxLength)
	if text == "" {
		return nil
	}
	return &text
}

func truncateRunes(value string, maxLength int) string {
	if utf8.RuneCountInString(value) <= maxLength {
		return value
	}
	return string([]rune(value)[:maxLength])
}

func onlyDigits(value string) string {
	var builder strings.Builder
	for _, character := range value {
		if character >= '0' && character <= '9' {
			builder.WriteRune(character)
		}
	}
	return builder.String()
}

// formatIntakeBRL writes money the way the lead form shows it (Intl pt-BR):
// "R$\u00a05.000,00".
func formatIntakeBRL(value float64) string {
	cents := int64(math.Round(value * 100))
	whole := strconv.FormatInt(cents/100, 10)
	var grouped strings.Builder
	for index, character := range whole {
		if index > 0 && (len(whole)-index)%3 == 0 {
			grouped.WriteByte('.')
		}
		grouped.WriteRune(character)
	}
	fraction := cents % 100
	return "R$\u00a0" + grouped.String() + "," + strconv.FormatInt(fraction/10, 10) + strconv.FormatInt(fraction%10, 10)
}
