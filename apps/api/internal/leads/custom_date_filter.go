package leads

import (
	"fmt"
	"net/url"
	"regexp"
	"strings"
	"time"
)

// leadCustomDateFilter narrows leads by a date custom field of the
// organization (for example "Data Última Alteração de Situação" of a vehicle
// protection account). From and To are calendar days (YYYY-MM-DD), both
// inclusive; either may be empty for an open-ended period.
type leadCustomDateFilter struct {
	Field string
	From  string
	To    string
}

var (
	leadCustomFieldKeyPattern = regexp.MustCompile(`^[a-z][a-z0-9_]{0,59}$`)
	leadCustomDayPattern      = regexp.MustCompile(`^\d{4}-\d{2}-\d{2}$`)
)

func (filter leadCustomDateFilter) isEmpty() bool {
	return filter.Field == ""
}

func parseLeadCustomDateFilter(values url.Values) (leadCustomDateFilter, error) {
	filter := leadCustomDateFilter{
		Field: strings.TrimSpace(values.Get("customDateField")),
		From:  strings.TrimSpace(values.Get("customDateFrom")),
		To:    strings.TrimSpace(values.Get("customDateTo")),
	}
	if filter.Field == "" {
		if filter.From != "" || filter.To != "" {
			return leadCustomDateFilter{}, fmt.Errorf("%w: customDateField is required with customDateFrom or customDateTo", ErrInvalidInput)
		}
		return leadCustomDateFilter{}, nil
	}
	if !leadCustomFieldKeyPattern.MatchString(filter.Field) {
		return leadCustomDateFilter{}, fmt.Errorf("%w: customDateField is invalid", ErrInvalidInput)
	}
	if filter.From == "" && filter.To == "" {
		return leadCustomDateFilter{}, fmt.Errorf("%w: customDateFrom or customDateTo is required", ErrInvalidInput)
	}
	for name, value := range map[string]string{"customDateFrom": filter.From, "customDateTo": filter.To} {
		if value == "" {
			continue
		}
		if !leadCustomDayPattern.MatchString(value) {
			return leadCustomDateFilter{}, fmt.Errorf("%w: %s must be a YYYY-MM-DD date", ErrInvalidInput, name)
		}
		if _, err := time.Parse(time.DateOnly, value); err != nil {
			return leadCustomDateFilter{}, fmt.Errorf("%w: %s is not a valid date", ErrInvalidInput, name)
		}
	}
	if filter.From != "" && filter.To != "" && filter.From > filter.To {
		return leadCustomDateFilter{}, fmt.Errorf("%w: customDateFrom must not be after customDateTo", ErrInvalidInput)
	}
	return filter, nil
}

// leadCustomDayValueSQL turns a stored custom field value into a sortable
// YYYY-MM-DD text: values saved by the date input (2026-03-28, optionally with
// a time after it) and values imported as 28/03/2026. Anything else is null and
// never matches. The "C" collation keeps the comparison purely by characters.
func leadCustomDayValueSQL(value string) string {
	return fmt.Sprintf(`(case
		when %[1]s ~ '^\d{4}-\d{2}-\d{2}' then substr(%[1]s, 1, 10)
		when %[1]s ~ '^\d{2}/\d{2}/\d{4}' then substr(%[1]s, 7, 4) || '-' || substr(%[1]s, 4, 2) || '-' || substr(%[1]s, 1, 2)
	end) collate "C"`, value)
}

// appendLeadCustomDateFilterCondition requires $1 to already hold the tenant
// organization id, as every lead filter builder in this package does. Only
// active date fields of that organization can be used.
func appendLeadCustomDateFilterCondition(args *[]any, where *[]string, leadAlias string, filter leadCustomDateFilter) {
	if filter.isEmpty() {
		return
	}
	*args = append(*args, filter.Field)
	fieldIndex := len(*args)
	day := leadCustomDayValueSQL(fmt.Sprintf("btrim(lead_custom.field_values->>$%d::text)", fieldIndex))
	conditions := []string{}
	if filter.From != "" {
		*args = append(*args, filter.From)
		conditions = append(conditions, fmt.Sprintf(`%s >= $%d::text collate "C"`, day, len(*args)))
	}
	if filter.To != "" {
		*args = append(*args, filter.To)
		conditions = append(conditions, fmt.Sprintf(`%s <= $%d::text collate "C"`, day, len(*args)))
	}
	*where = append(*where, fmt.Sprintf(`exists (
		select 1
		from private.lead_custom_field_values lead_custom
		join private.lead_custom_field_definitions lead_custom_definition
		  on lead_custom_definition.organization_id = lead_custom.organization_id
		 and lead_custom_definition.field_key = $%[1]d::text
		 and lead_custom_definition.field_type = 'date'
		 and lead_custom_definition.is_active = true
		where lead_custom.lead_id = %[2]s.id
		  and lead_custom.organization_id = $1::uuid
		  and %[3]s
	)`, fieldIndex, leadAlias, strings.Join(conditions, "\n		  and ")))
}
