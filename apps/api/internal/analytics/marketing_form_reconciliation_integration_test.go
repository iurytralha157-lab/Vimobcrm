package analytics

import (
	"encoding/json"
	"fmt"
	"net/url"
	"strings"
	"testing"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestCampaignInsightsReconcilesKnownFormReceipts(t *testing.T) {
	ctx, database := openMarketingSalesFixture(t)
	if _, err := database.Pool().Exec(ctx, marketingFormFixturesSQL); err != nil {
		t.Fatalf("prepare form fixture: %v", err)
	}
	submittedAt := time.Date(2026, 11, 6, 14, 0, 0, 0, time.UTC)
	var nextReceipt int
	insertReceipt := func(org string, signed bool, receivedAt time.Time, changes []map[string]any, checkpoints map[string]map[string]string) {
		t.Helper()
		nextReceipt++
		raw, err := json.Marshal(map[string]any{"entry": []map[string]any{{"id": "form_page", "changes": changes}}})
		if err != nil {
			t.Fatal(err)
		}
		checkpointPayload, err := json.Marshal(map[string]any{"vimob_item_outcomes": checkpoints})
		if err != nil {
			t.Fatal(err)
		}
		_, err = database.Pool().Exec(ctx, `
			insert into public.meta_webhook_events (id, organization_id, signature_valid, created_at, received_at, raw_payload, payload)
			values ($1::uuid, nullif($2, '')::uuid, $3, $4, $4, $5::jsonb, $6::jsonb)
			on conflict (id) do nothing`, fmt.Sprintf("10000000-0000-4000-8000-%012d", nextReceipt), org, signed, receivedAt,
			string(raw), string(checkpointPayload))
		if err != nil {
			t.Fatalf("insert fixture receipt: %v", err)
		}
	}
	form := func(id string, created any, ad string, campaign string) map[string]any {
		return map[string]any{"field": "leadgen", "value": map[string]any{
			"leadgen_id": id, "form_id": "form_identifier", "created_time": created, "ad_id": ad, "campaign_id": campaign,
		}}
	}
	outcome := func(state, organization string) map[string]string {
		return map[string]string{"state": state, "organization_id": organization}
	}
	for _, receipt := range []struct {
		id, state, organization, owner, ad, campaign string
		signed                                       bool
		created                                      any
		delay                                        time.Duration
	}{
		{"810001", "permanent_failure", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810001", "duplicate", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), time.Minute},
		{"810002", "retry", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.UnixMilli(), 0},
		{"810003", "retry", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810003", "permanent_failure", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), time.Minute},
		{"810004", "processed", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810005", "duplicate", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810006", "discarded", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810007", "quarantined", businessOrg, businessOrg, "matched_form_ad", "", true, "malformed-time", 0},
		{"810008", "quarantined", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Add(-24 * time.Hour).Unix(), 0},
		{"810009", "quarantined", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810009", "retry", businessOrg, businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 2 * time.Minute},
		{"810010", "permanent_failure", businessOtherOrg, businessOtherOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810011", "permanent_failure", businessOrg, businessOtherOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810012", "permanent_failure", businessOrg, businessOrg, "matched_form_ad", "", false, submittedAt.Unix(), 0},
		{"810013", "permanent_failure", businessOrg, "", "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810014", "permanent_failure", "", businessOrg, "matched_form_ad", "", true, submittedAt.Unix(), 0},
		{"810015", "quarantined", businessOrg, businessOrg, "", "direct_form_campaign", true, submittedAt.Unix(), 0},
		{"810016", "permanent_failure", businessOrg, businessOrg, "unknown_form_ad", "", true, submittedAt.Unix(), 0},
		{"810017", "permanent_failure", businessOrg, businessOrg, "matched_form_ad", "contradictory_campaign", true, submittedAt.Unix(), 0},
	} {
		insertReceipt(receipt.organization, receipt.signed, submittedAt.Add(receipt.delay),
			[]map[string]any{form(receipt.id, receipt.created, receipt.ad, receipt.campaign)},
			map[string]map[string]string{"lead:0": outcome(receipt.state, receipt.owner)})
	}
	// The non-lead and invalid object do not consume a worker position. The
	// first valid leadgen item has no valid identifier but still consumes one.
	insertReceipt(businessOrg, true, submittedAt.Add(time.Hour), []map[string]any{
		{"field": "not_a_lead", "value": map[string]any{}}, {"field": "leadgen", "value": "invalid"},
		form("", submittedAt.Unix(), "matched_form_ad", ""), form("810018", submittedAt.Unix(), "matched_form_ad", ""),
	}, map[string]map[string]string{"lead:0": outcome("discarded", businessOrg), "lead:1": outcome("waiting_config", businessOrg)})
	// A mixed-organization batch intentionally has no organization on the
	// envelope. Only the checkpoint for the organization's own item can count.
	insertReceipt("", true, submittedAt.Add(2*time.Hour), []map[string]any{
		form("810019", submittedAt.Unix(), "matched_form_ad", ""), form("810020", submittedAt.Unix(), "matched_form_ad", ""),
	}, map[string]map[string]string{"lead:0": outcome("waiting_config", businessOrg), "lead:1": outcome("permanent_failure", businessOtherOrg)})

	repo := NewRepository(database)
	admin := tenant.Context{OrganizationID: businessOrg, UserID: businessLeader, MemberRole: "admin"}
	type counts map[string]float64
	for _, tc := range []struct {
		name, campaign string
		filters        url.Values
		want           counts
		coverage       bool
	}{
		{"known signed ids and dedup", "associated_form_campaign", nil, counts{"knownIds": 9, "matchedIds": 2, "pendingIds": 4, "terminalUnmatchedIds": 2, "indeterminateIds": 1}, true},
		{"all provider dimensions", "associated_form_campaign", url.Values{"accountId": {"act_form"}, "pageId": {"form_page"}, "campaignId": {"associated_form_campaign"}, "adSetId": {"form_adset"}, "adId": {"matched_form_ad"}, "objective": {"OUTCOME_LEADS"}}, counts{"knownIds": 9, "matchedIds": 2, "pendingIds": 4, "terminalUnmatchedIds": 2, "indeterminateIds": 1}, true},
		{"signed campaign without ad", "direct_form_campaign", nil, counts{"knownIds": 1, "matchedIds": 0, "pendingIds": 0, "terminalUnmatchedIds": 1, "indeterminateIds": 0}, true},
		{"wrong account", "associated_form_campaign", url.Values{"accountId": {"act_other_form"}}, nil, true},
		{"wrong page", "associated_form_campaign", url.Values{"pageId": {"another_form_page"}}, nil, true},
		{"wrong ad set", "associated_form_campaign", url.Values{"adSetId": {"another_adset"}}, nil, true},
		{"wrong ad", "associated_form_campaign", url.Values{"adId": {"another_ad"}}, nil, true},
		{"not attributable to selected user", "associated_form_campaign", url.Values{"userId": {businessBroker}}, nil, false},
		{"not attributable to WhatsApp", "associated_form_campaign", url.Values{"source": {"whatsapp"}}, nil, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			filters := url.Values{"dateFrom": {"2026-11-06"}, "dateTo": {"2026-11-06"}}
			for key, values := range tc.filters {
				filters[key] = values
			}
			item, err := repo.CampaignInsights(ctx, admin, filters)
			if err != nil {
				t.Fatal(err)
			}
			quality := item["dataQuality"].(map[string]any)
			if got := quality["formReconciliationCoverage"]; (got == "retained_signed_receipts_with_known_campaign") != tc.coverage {
				t.Fatalf("unexpected coverage: %v", got)
			}
			var found any
			for _, row := range item["campaigns"].([]any) {
				campaign := row.(map[string]any)
				if campaign["campaign_id"] == tc.campaign {
					found = campaign["formReconciliation"]
				}
			}
			if tc.want == nil {
				if found != nil {
					t.Fatalf("unexpected reconciliation: %#v", found)
				}
				return
			}
			values, ok := found.(map[string]any)
			if !ok || len(values) != len(tc.want) {
				t.Fatalf("unexpected reconciliation: %#v", found)
			}
			for key, want := range tc.want {
				if values[key] != want {
					t.Fatalf("%s=%v, want %v; got %#v", key, values[key], want, values)
				}
			}
			encoded, err := json.Marshal(item)
			if err != nil || strings.Contains(string(encoded), "810001") || strings.Contains(string(encoded), "form_identifier") {
				t.Fatal("individual submission metadata must not be returned by the API")
			}
		})
	}
	t.Run("receipt counts require organization-wide lead access", func(t *testing.T) {
		limited := tenant.Context{OrganizationID: businessOrg, UserID: businessBroker,
			Permissions: []string{permissions.DashboardCampaignsView, permissions.LeadViewOwn}}
		item, err := repo.CampaignInsights(ctx, limited, url.Values{"dateFrom": {"2026-11-06"}, "dateTo": {"2026-11-06"}})
		if err != nil {
			t.Fatal(err)
		}
		if got := item["dataQuality"].(map[string]any)["formReconciliationCoverage"]; got != nil {
			t.Fatalf("restricted lead access received organization-wide reconciliation: %v", got)
		}
		for _, row := range item["campaigns"].([]any) {
			if got := row.(map[string]any)["formReconciliation"]; got != nil {
				t.Fatalf("restricted lead access received campaign reconciliation: %v", got)
			}
		}
	})
	t.Run("CRM form summary excludes a pending lead", func(t *testing.T) {
		item, err := repo.CampaignInsights(ctx, admin, url.Values{"dateFrom": {"2026-11-07"}, "dateTo": {"2026-11-07"}})
		if err != nil {
			t.Fatal(err)
		}
		if got := item["summary"].(map[string]any)["crmConfirmedFormLeads"]; got != float64(1) {
			t.Fatalf("confirmed CRM forms = %v, want 1", got)
		}
	})
}

const marketingFormFixturesSQL = `
insert into public.leads (id, organization_id, name, source, assigned_user_id, deal_status, meta_lead_id, metadata) values
 ('10000000-0000-4000-8000-000000000401', '10000000-0000-4000-8000-000000000001', 'Canonical', 'meta', '10000000-0000-4000-8000-000000000012', 'open', null, '{}'),
 ('10000000-0000-4000-8000-000000000402', '10000000-0000-4000-8000-000000000001', 'Incomplete', 'meta', '10000000-0000-4000-8000-000000000012', 'open', '810002', '{"meta_details_status":"pending"}'),
 ('10000000-0000-4000-8000-000000000403', '10000000-0000-4000-8000-000000000002', 'Foreign', 'meta', '10000000-0000-4000-8000-000000000015', 'open', '810003', '{}'),
 ('10000000-0000-4000-8000-000000000405', '10000000-0000-4000-8000-000000000001', 'Legacy', 'meta', '10000000-0000-4000-8000-000000000012', 'open', '810005', '{}')
on conflict (id) do nothing;
insert into public.lead_entry_events (id, organization_id, lead_id, entry_type, occurred_at, created_at, is_countable, provider, source, provider_event_id, page_id, form_id) values
 ('10000000-0000-4000-8000-000000000411', '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000401', 'initial', '2026-11-07 10:00Z', '2026-11-07 10:00Z', true, 'meta', 'meta', '810001', 'form_page', 'form_identifier'),
 ('10000000-0000-4000-8000-000000000412', '10000000-0000-4000-8000-000000000001', '10000000-0000-4000-8000-000000000402', 'initial', '2026-11-07 10:00Z', '2026-11-07 10:00Z', true, 'meta', 'meta', '810002', 'form_page', 'form_identifier'),
 ('10000000-0000-4000-8000-000000000413', '10000000-0000-4000-8000-000000000002', '10000000-0000-4000-8000-000000000403', 'initial', '2026-11-07 10:00Z', '2026-11-07 10:00Z', true, 'meta', 'meta', '810003', 'form_page', 'form_identifier')
on conflict (id) do nothing;
insert into public.marketing_performance_daily (organization_id, provider, external_account_id, level, entity_id, metric_date,
  campaign_id, campaign_name, adset_id, ad_id, objective, raw_actions) values
 ('10000000-0000-4000-8000-000000000001', 'meta', 'act_form', 'ad', 'matched_form_ad', '2026-11-03', 'associated_form_campaign', 'Form Campaign', 'form_adset', 'matched_form_ad', 'OUTCOME_LEADS', '{"vimob_page_id":"form_page"}'),
 ('10000000-0000-4000-8000-000000000002', 'meta', 'act_foreign_form', 'ad', 'unknown_form_ad', '2026-11-03', 'foreign_form_campaign', 'Foreign Campaign', null, 'unknown_form_ad', 'OUTCOME_LEADS', '{}')
on conflict do nothing;`
