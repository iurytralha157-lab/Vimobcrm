package leads

import (
	"errors"
	"net/url"
	"strings"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestParseLeadCustomDateFilter(t *testing.T) {
	cases := []struct {
		name  string
		query string
		want  leadCustomDateFilter
		err   bool
	}{
		{name: "empty", query: ""},
		{name: "period", query: "customDateField=data_ultima_alteracao&customDateFrom=2026-11-01&customDateTo=2026-11-30",
			want: leadCustomDateFilter{Field: "data_ultima_alteracao", From: "2026-11-01", To: "2026-11-30"}},
		{name: "only until", query: "customDateField=data_adesao&customDateTo=2026-01-31",
			want: leadCustomDateFilter{Field: "data_adesao", To: "2026-01-31"}},
		{name: "only since", query: "customDateField=data_adesao&customDateFrom=2026-01-01",
			want: leadCustomDateFilter{Field: "data_adesao", From: "2026-01-01"}},
		{name: "field without period", query: "customDateField=data_adesao", err: true},
		{name: "period without field", query: "customDateFrom=2026-01-01", err: true},
		{name: "invalid key", query: "customDateField=Data;drop&customDateFrom=2026-01-01", err: true},
		{name: "brazilian date", query: "customDateField=data_adesao&customDateFrom=01/01/2026", err: true},
		{name: "impossible date", query: "customDateField=data_adesao&customDateFrom=2026-02-30", err: true},
		{name: "reversed", query: "customDateField=data_adesao&customDateFrom=2026-02-01&customDateTo=2026-01-01", err: true},
	}
	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			values, _ := url.ParseQuery(tc.query)
			got, err := parseLeadCustomDateFilter(values)
			if tc.err {
				if !errors.Is(err, ErrInvalidInput) {
					t.Fatalf("expected invalid input, got %v", err)
				}
				return
			}
			if err != nil || got != tc.want {
				t.Fatalf("got %+v, %v; want %+v", got, err, tc.want)
			}
		})
	}
}

func TestLeadCustomDateFilterReachesContactsAndPipeline(t *testing.T) {
	query, _ := url.ParseQuery("customDateField=data_ultima_alteracao&customDateFrom=2026-11-01&customDateTo=2026-11-30")
	actor := tenant.Context{OrganizationID: "11111111-1111-4111-8111-111111111111", UserID: "22222222-2222-4222-8222-222222222222"}

	contactFilter, err := ParseContactListFilter(query)
	if err != nil {
		t.Fatal(err)
	}
	contactWhere, contactArgs, err := buildContactWhere(actor, contactFilter)
	if err != nil {
		t.Fatal(err)
	}
	assertCustomDateClause(t, strings.Join(contactWhere, " and "), contactArgs)

	boardFilter, err := ParsePipelineBoardFilter(query)
	if err != nil {
		t.Fatal(err)
	}
	boardWhere, boardArgs, err := buildPipelineLeadWhere(actor, boardFilter)
	if err != nil {
		t.Fatal(err)
	}
	assertCustomDateClause(t, strings.Join(boardWhere, " and "), boardArgs)
}

func assertCustomDateClause(t *testing.T, where string, args []any) {
	t.Helper()
	for _, fragment := range []string{
		"private.lead_custom_field_values lead_custom",
		"lead_custom_definition.field_type = 'date'",
		"lead_custom_definition.is_active = true",
		"lead_custom.organization_id = $1::uuid",
	} {
		if !strings.Contains(where, fragment) {
			t.Fatalf("missing %q in %s", fragment, where)
		}
	}
	tail := args[len(args)-3:]
	if tail[0] != "data_ultima_alteracao" || tail[1] != "2026-11-01" || tail[2] != "2026-11-30" {
		t.Fatalf("unexpected bound values %v", tail)
	}
}
