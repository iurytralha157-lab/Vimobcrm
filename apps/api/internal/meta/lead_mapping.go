package meta

import (
	"maps"
	"net/mail"
	"slices"
	"strings"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/metafields"
)

func mapLeadData(details map[string]any, change leadgenChange, integration metaIntegration, formConfig metaFormConfig) leadData {
	fields := extractFieldData(details)
	if len(fields) == 0 {
		fields = extractFieldData(change.Raw)
	}

	lead := leadData{
		Name:      "Lead Meta",
		Custom:    map[string]any{},
		RawFields: map[string]any{},
		Meta: map[string]any{
			"leadgen_id":             change.LeadgenID,
			"form_id":                change.FormID,
			"page_id":                change.PageID,
			"campaign_id":            metaText(details, change.Raw, "campaign_id"),
			"campaign_name":          metaText(details, change.Raw, "campaign_name"),
			"adset_id":               metaText(details, change.Raw, "adset_id"),
			"adset_name":             metaText(details, change.Raw, "adset_name"),
			"ad_id":                  metaText(details, change.Raw, "ad_id"),
			"ad_name":                metaText(details, change.Raw, "ad_name"),
			"creative_id":            metaText(details, change.Raw, "creative_id"),
			"creative_name":          metaText(details, change.Raw, "creative_name"),
			"creative_type":          metaText(details, change.Raw, "creative_type"),
			"creative_url":           metaText(details, change.Raw, "creative_url"),
			"creative_video_url":     metaText(details, change.Raw, "creative_video_url"),
			"creative_instagram_url": metaText(details, change.Raw, "creative_instagram_url"),
			"creative_permalink_url": metaText(details, change.Raw, "creative_permalink_url"),
		},
	}

	mapping, conflicts := metafields.Resolve(integration.FieldMapping, formConfig.FieldMapping)
	review := map[string]bool{}
	for _, conflict := range conflicts {
		review[conflict.Target] = true
	}

	candidates := map[string]leadFieldCandidate{}
	for _, field := range fields {
		if len(field.Values) == 0 {
			continue
		}
		value := strings.TrimSpace(field.Values[0])
		if value == "" {
			continue
		}
		key := strings.TrimSpace(field.Name)
		lowerKey := metafields.Key(key)
		previous, _ := lead.RawFields[key].([]string)
		lead.RawFields[key] = append(previous, field.Values...)

		target, explicitlyMapped := mapping[lowerKey]
		if !explicitlyMapped {
			target = guessLeadTarget(lowerKey)
		}
		if target == "" || target == "custom" {
			lead.Custom[key] = value
			continue
		}
		if !metafields.Singular(target) {
			continue
		}
		switch target {
		case "email":
			address, err := mail.ParseAddress(value)
			if err != nil || address.Address != value {
				continue
			}
		case "phone":
			canonical, err := canonicalizeMetaPhoneContact(value)
			if err != nil || canonical == "" {
				continue
			}
			value = canonical
		}

		rank := 1
		if metafields.CanonicalTarget(lowerKey) == target {
			rank = 2
		}
		if target == "name" && (lowerKey == "full_name" || lowerKey == "nome_completo") {
			rank = 3
		}
		if explicitlyMapped {
			rank += 3
		}
		current := candidates[target]
		if current.rank > 0 && current.value != value {
			review[target] = true
		}
		if rank > current.rank {
			candidates[target] = leadFieldCandidate{value: value, rank: rank}
		} else if rank == current.rank && current.value != value {
			current.ambiguous = true
			candidates[target] = current
		}
	}

	for target, candidate := range candidates {
		if candidate.ambiguous {
			continue
		}
		value := candidate.value
		switch target {
		case "name":
			lead.Name = value
			lead.NameFromProvider = true
		case "email":
			lead.Email = &value
		case "phone":
			lead.Phone = &value
		case "message":
			lead.Message = &value
		case "cargo":
			lead.Cargo = &value
		case "empresa":
			lead.Empresa = &value
		case "cidade":
			lead.Cidade = &value
		case "bairro":
			lead.Bairro = &value
		}
	}
	lead.MappingReview = slices.Sorted(maps.Keys(review))

	if name := cleanAnyString(formConfig.DefaultValues["name"]); name != nil && lead.Name == "Lead Meta" {
		lead.Name = *name
	}
	return lead
}

type leadFieldCandidate struct {
	value     string
	rank      int
	ambiguous bool
}

type metaLeadIntakeDisposition uint8

const (
	metaLeadIntakeReady metaLeadIntakeDisposition = iota
	metaLeadIntakeIgnoreTest
	metaLeadIntakeWaitForIdentity
)

func classifyMetaLeadIntake(details map[string]any, raw map[string]any, lead leadData) metaLeadIntakeDisposition {
	detailFields := extractFieldData(details)
	rawFields := extractFieldData(raw)
	if isMetaTestLead(detailFields) || isMetaTestLead(rawFields) {
		return metaLeadIntakeIgnoreTest
	}
	if len(detailFields) == 0 && len(rawFields) == 0 {
		return metaLeadIntakeWaitForIdentity
	}
	if !hasProviderMappedLeadName(lead) {
		return metaLeadIntakeWaitForIdentity
	}
	return metaLeadIntakeReady
}

func isMetaTestLead(fields []fieldData) bool {
	for _, field := range fields {
		for _, value := range field.Values {
			normalized := strings.ToLower(strings.TrimSpace(value))
			if strings.HasPrefix(normalized, "<test lead: dummy data") ||
				strings.HasPrefix(normalized, "test lead: dummy data") {
				return true
			}
		}
	}
	return false
}

func hasProviderMappedLeadName(lead leadData) bool {
	return lead.NameFromProvider && strings.TrimSpace(lead.Name) != ""
}

func setMetaLeadDetailsState(metadata map[string]any, detailsError string) {
	if metadata == nil {
		return
	}
	detailsError = strings.TrimSpace(detailsError)
	if detailsError == "" {
		metadata["meta_details_status"] = "complete"
		delete(metadata, "meta_details_error")
		return
	}
	metadata["meta_details_status"] = "pending"
	metadata["meta_details_error"] = truncateMetaLeadText(detailsError, 1000)
}

func truncateMetaLeadText(value string, maximum int) string {
	value = strings.TrimSpace(value)
	if maximum <= 0 {
		return ""
	}
	runes := []rune(value)
	if len(runes) <= maximum {
		return value
	}
	return string(runes[:maximum])
}

func extractFieldData(payload map[string]any) []fieldData {
	raw := payload["field_data"]
	if raw == nil {
		if nested, ok := payload["lead_data"].(map[string]any); ok {
			raw = nested["field_data"]
		}
	}

	items, ok := raw.([]any)
	if !ok {
		return nil
	}

	out := []fieldData{}
	for _, itemValue := range items {
		item, ok := itemValue.(map[string]any)
		if !ok {
			continue
		}
		field := fieldData{Name: textFromAny(item["name"])}
		switch values := item["values"].(type) {
		case []any:
			for _, value := range values {
				if text := textFromAny(value); text != "" {
					field.Values = append(field.Values, text)
				}
			}
		case []string:
			field.Values = append(field.Values, values...)
		case string:
			if strings.TrimSpace(values) != "" {
				field.Values = append(field.Values, strings.TrimSpace(values))
			}
		}
		if len(field.Values) > 0 {
			out = append(out, field)
		}
	}
	return out
}

func buildLeadMetadata(details map[string]any, change leadgenChange, integration metaIntegration, formConfig metaFormConfig, lead leadData) map[string]any {
	return map[string]any{
		"source":                     "meta",
		"source_type":                "meta_lead_ads",
		"integration_id":             integration.ID,
		"form_config_id":             formConfig.ID,
		"page_id":                    change.PageID,
		"page_name":                  nullablePointer(integration.PageName),
		"form_id":                    change.FormID,
		"form_name":                  nullablePointer(formConfig.FormName),
		"leadgen_id":                 change.LeadgenID,
		"created_time":               change.CreatedTime,
		"campaign_id":                metaText(details, change.Raw, "campaign_id"),
		"campaign_name":              metaText(details, change.Raw, "campaign_name"),
		"adset_id":                   metaText(details, change.Raw, "adset_id"),
		"adset_name":                 metaText(details, change.Raw, "adset_name"),
		"ad_id":                      metaText(details, change.Raw, "ad_id"),
		"ad_name":                    metaText(details, change.Raw, "ad_name"),
		"creative_id":                metaText(details, change.Raw, "creative_id"),
		"creative_name":              metaText(details, change.Raw, "creative_name"),
		"creative_type":              metaText(details, change.Raw, "creative_type"),
		"creative_url":               metaText(details, change.Raw, "creative_url"),
		"creative_video_url":         metaText(details, change.Raw, "creative_video_url"),
		"creative_thumbnail_url":     metaText(details, change.Raw, "creative_thumbnail_url"),
		"creative_instagram_url":     metaText(details, change.Raw, "creative_instagram_url"),
		"creative_permalink_url":     metaText(details, change.Raw, "creative_permalink_url"),
		"creative_destination_url":   metaText(details, change.Raw, "creative_destination_url"),
		"field_data":                 lead.RawFields,
		"custom_fields":              lead.Custom,
		"meta_mapping_review_fields": lead.MappingReview,
	}
}

func leadMetaPayload(details map[string]any, lead leadData) string {
	// Details belong to the routed submission. The signed receipt belongs to
	// the inbox because its other entries may belong to different organizations.
	return jsonb(map[string]any{
		"lead_details": details,
		"fields":       lead.RawFields,
	})
}

func sourceDetail(integration metaIntegration, formConfig metaFormConfig) string {
	for _, value := range []*string{
		formConfig.SourceDetails,
		formConfig.FormName,
		integration.PageName,
	} {
		if value != nil && strings.TrimSpace(*value) != "" {
			return strings.TrimSpace(*value)
		}
	}
	return "Meta Lead Ads"
}

func resolvePropertyID(formConfig metaFormConfig) *string {
	for _, value := range []*string{
		formConfig.PropertyID,
		uuidPointer(formConfig.DefaultValues["property_id"]),
		uuidPointer(formConfig.DefaultValues["interest_property_id"]),
	} {
		if value != nil {
			return value
		}
	}
	return nil
}

func interestValue(defaults map[string]any) *string {
	for _, key := range []string{"valor_interesse", "interest_value", "valor", "value"} {
		value := textFromAny(defaults[key])
		if value != "" {
			return &value
		}
	}
	return nil
}

func tagIDs(formConfig metaFormConfig) []string {
	ids := []string{}
	for _, tagID := range formConfig.AutoTags {
		if !slices.Contains(ids, tagID) {
			ids = append(ids, tagID)
		}
	}
	for _, tagID := range stringSlice(formConfig.DefaultValues["auto_tags"]) {
		if !slices.Contains(ids, tagID) {
			ids = append(ids, tagID)
		}
	}
	return ids
}

func metaText(primary map[string]any, fallback map[string]any, keys ...string) string {
	for _, key := range keys {
		if value := textFromAny(primary[key]); value != "" {
			return value
		}
		if value := textFromAny(fallback[key]); value != "" {
			return value
		}
	}
	return ""
}

func hasFieldData(payload map[string]any) bool {
	// A present but empty field_data is not an identity snapshot. Fetch Graph
	// details instead of retrying the same empty webhook payload indefinitely.
	return len(extractFieldData(payload)) > 0
}

func guessLeadTarget(key string) string {
	if target := metafields.CanonicalTarget(key); target != "" {
		return target
	}
	switch {
	case key == "last_name" || key == "sobrenome":
		return ""
	case strings.Contains(key, "nome") || strings.Contains(key, "name"):
		return "name"
	case strings.Contains(key, "email") || strings.Contains(key, "e-mail"):
		return "email"
	case strings.Contains(key, "phone") || strings.Contains(key, "fone") || strings.Contains(key, "telefone") || strings.Contains(key, "whatsapp"):
		return "phone"
	case strings.Contains(key, "mensagem") || strings.Contains(key, "message") || strings.Contains(key, "observ"):
		return "message"
	case strings.Contains(key, "cargo"):
		return "cargo"
	case strings.Contains(key, "empresa") || strings.Contains(key, "company"):
		return "empresa"
	case strings.Contains(key, "cidade") || strings.Contains(key, "city"):
		return "cidade"
	case strings.Contains(key, "bairro") || strings.Contains(key, "neighborhood"):
		return "bairro"
	default:
		return ""
	}
}
