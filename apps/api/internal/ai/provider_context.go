package ai

import (
	"encoding/json"
	"strconv"
	"strings"
	"unicode"
)

const (
	maxProviderRequestBytes  = 32 << 10
	maxProviderResponseBytes = 1 << 20
	maxProviderOutputTokens  = 1024
)

type providerLeadContext struct {
	Status     string `json:"status,omitempty"`
	DealStatus string `json:"dealStatus,omitempty"`
}

type providerPropertyContext struct {
	Code         string `json:"code,omitempty"`
	PropertyType string `json:"propertyType,omitempty"`
	Modality     string `json:"modality,omitempty"`
	City         string `json:"city,omitempty"`
	Neighborhood string `json:"neighborhood,omitempty"`
	SalePrice    string `json:"salePrice,omitempty"`
}

type providerUsage struct {
	InputTokens  int `json:"input_tokens"`
	OutputTokens int `json:"output_tokens"`
}

func buildInput(request RunRequest, contextData LeadContext) string {
	input := struct {
		UserMessage string                    `json:"userMessage"`
		Lead        *providerLeadContext      `json:"leadContext,omitempty"`
		Properties  []providerPropertyContext `json:"candidateProperties,omitempty"`
	}{UserMessage: request.Message}

	if len(contextData.Lead) > 0 {
		input.Lead = &providerLeadContext{
			Status:     providerEnum(contextData.Lead["status"], "new", "contacted", "qualified", "lost", "won"),
			DealStatus: providerEnum(contextData.Lead["deal_status"], "open", "won", "lost"),
		}
	}
	for _, property := range contextData.Properties[:min(len(contextData.Properties), 5)] {
		item := providerPropertyContext{
			Code:         providerCatalogLabel(property["code"], 40, true),
			PropertyType: providerCatalogLabel(property["property_type"], 40, false),
			Modality:     providerCatalogLabel(property["modality"], 30, false),
			City:         providerCatalogLabel(property["city"], 60, false),
			Neighborhood: providerCatalogLabel(property["neighborhood"], 60, false),
		}
		price, _ := property["sale_price"].(string)
		if number, err := strconv.ParseFloat(price, 64); err == nil && number > 0 && number < 1e12 {
			item.SalePrice = strconv.FormatFloat(number, 'f', 2, 64)
		}
		if item != (providerPropertyContext{}) {
			input.Properties = append(input.Properties, item)
		}
	}
	body, _ := json.Marshal(input)
	return string(body)
}

func providerEnum(value any, allowed ...string) string {
	text, _ := value.(string)
	text = strings.ToLower(strings.TrimSpace(text))
	for _, candidate := range allowed {
		if text == candidate {
			return candidate
		}
	}
	return ""
}

func providerCatalogLabel(value any, maximum int, isCode bool) string {
	text, _ := value.(string)
	text = strings.TrimSpace(text)
	if len(text) > maximum {
		return ""
	}
	for _, character := range text {
		if unicode.IsLetter(character) || character == '-' || (isCode && unicode.IsDigit(character)) {
			continue
		}
		if !isCode && (character == ' ' || character == '\'') {
			continue
		}
		return ""
	}
	return text
}
