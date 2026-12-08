package leads

import (
	"fmt"
	"net/url"
	"strings"
)

// leadPropertyFilter narrows leads by the properties they are linked to:
// the lead's own property, its primary interest and any extra interests
// (metadata interestPropertyIds or portal lead_property_interests rows).
type leadPropertyFilter struct {
	PropertyID    string
	DealType      string
	PortfolioType string
	PropertyType  string
}

func (filter leadPropertyFilter) isEmpty() bool {
	return filter.PropertyID == "" && filter.DealType == "" && filter.PortfolioType == "" && filter.PropertyType == ""
}

func parseLeadPropertyFilter(values url.Values) (leadPropertyFilter, error) {
	filter := leadPropertyFilter{
		PropertyID:    cleanContactFilterValue(values.Get("propertyId")),
		DealType:      strings.ToLower(cleanContactFilterValue(values.Get("propertyDealType"))),
		PortfolioType: strings.ToLower(cleanContactFilterValue(values.Get("propertyPortfolioType"))),
		PropertyType:  cleanContactFilterValue(values.Get("propertyTypeName")),
	}
	if filter.PropertyID != "" {
		normalized, ok := normalizeUUID(filter.PropertyID)
		if !ok {
			return leadPropertyFilter{}, fmt.Errorf("%w: propertyId is invalid", ErrInvalidInput)
		}
		filter.PropertyID = normalized
	}
	if filter.DealType != "" && !validEnum(filter.DealType, "venda", "locacao") {
		return leadPropertyFilter{}, fmt.Errorf("%w: propertyDealType is invalid", ErrInvalidInput)
	}
	if filter.PortfolioType != "" && !validEnum(filter.PortfolioType, "ready", "launch", "third_party") {
		return leadPropertyFilter{}, fmt.Errorf("%w: propertyPortfolioType is invalid", ErrInvalidInput)
	}
	if len([]rune(filter.PropertyType)) > 120 || strings.ContainsRune(filter.PropertyType, '\x00') {
		return leadPropertyFilter{}, fmt.Errorf("%w: propertyTypeName is invalid", ErrInvalidInput)
	}
	return filter, nil
}

// leadPropertyDealTypeValues mirrors the property catalog vocabulary: a mixed
// listing ("Venda e Aluguel") must match both deal types, and launches sell.
func leadPropertyDealTypeValues(dealType string) []string {
	shared := []string{
		"venda e aluguel", "venda e locacao", "venda e locação",
		"venda/locacao", "venda/locação", "venda/aluguel", "venda_locacao",
	}
	switch dealType {
	case "venda":
		return append([]string{"venda", "sale", "lancamento", "lançamento", "launch", "release"}, shared...)
	case "locacao":
		return append([]string{
			"aluguel", "locacao", "locação", "locacao anual", "locação anual",
			"rent", "temporada", "season", "rental_catalog",
		}, shared...)
	default:
		return nil
	}
}

// appendLeadPropertyFilterConditions requires $1 to already hold the tenant
// organization id, as every lead filter builder in this package does.
func appendLeadPropertyFilterConditions(args *[]any, where *[]string, leadAlias string, filter leadPropertyFilter) {
	if filter.isEmpty() {
		return
	}
	propertyConditions := []string{"p.organization_id = $1::uuid"}
	add := func(clause string, value any) {
		*args = append(*args, value)
		propertyConditions = append(propertyConditions, fmt.Sprintf(clause, len(*args)))
	}
	if filter.PropertyID != "" {
		add("p.id = $%d::uuid", filter.PropertyID)
	}
	if values := leadPropertyDealTypeValues(filter.DealType); len(values) > 0 {
		add(`(
			lower(trim(coalesce(p.finalidade, ''))) = any($%[1]d::text[])
			or (
				trim(coalesce(p.finalidade, '')) = ''
				and lower(trim(coalesce(p.tipo_de_negocio, ''))) = any($%[1]d::text[])
			)
		)`, values)
	}
	if filter.PortfolioType != "" {
		add("p.portfolio_type = $%d", filter.PortfolioType)
	}
	if filter.PropertyType != "" {
		add("lower(trim(coalesce(nullif(p.tipo, ''), nullif(p.tipo_de_imovel, ''), ''))) = lower(trim($%d))", filter.PropertyType)
	}
	linkCondition := `(
		p.id = ` + leadAlias + `.property_id
		or p.id = ` + leadAlias + `.interest_property_id
		or (
			jsonb_typeof(` + leadAlias + `.metadata->'interestPropertyIds') = 'array'
			and ` + leadAlias + `.metadata->'interestPropertyIds' ? p.id::text
		)
		or exists (
			select 1
			from public.lead_property_interests lead_interest
			where lead_interest.lead_id = ` + leadAlias + `.id
			  and lead_interest.property_id = p.id
		)
	)`
	*where = append(*where, `exists (
		select 1
		from public.properties p
		where `+strings.Join(propertyConditions, "\n		  and ")+`
		  and `+linkCondition+`
	)`)
}
