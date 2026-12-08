package leads

import (
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgtype"
)

func TestLeadReadModelsOmitMixedMetaReceipts(t *testing.T) {
	for _, fixture := range []struct {
		label          string
		organizationID string
		answer         string
		foreignAnswer  string
	}{
		{"organization-a", historyPageTestOrg, "answer-for-a", "answer-for-b"},
		{"organization-b", historyPageTestOtherOrg, "answer-for-b", "answer-for-a"},
	} {
		t.Run(fixture.label, func(t *testing.T) {
			submission := fmt.Sprintf(`{
				"field_data":[{"name":"interest","values":[%q]}],
				"campaign_name":"scoped-campaign",
				"webhook_payload":{"object":"page","entry":[{"changes":[
					{"field":"leadgen","value":{"leadgen_id":"receipt-only-a","answer":"answer-for-a"}},
					{"field":"leadgen","value":{"leadgen_id":"receipt-only-b","answer":"answer-for-b"}}
				]}]},
				"portal":{"webhook_payload":{"object":"portal","entry":[{"changes":[
					{"field":"contact_created","value":{"reference":"legitimate-portal-reference"}}
				]}]}}
			}`, fixture.answer)
			validText := func(value string) pgtype.Text { return pgtype.Text{Valid: true, String: value} }
			verify := func(t *testing.T, result string) {
				t.Helper()
				for _, marker := range []string{fixture.foreignAnswer, "receipt-only-a", "receipt-only-b"} {
					if strings.Contains(result, marker) {
						t.Errorf("projection exposed an item from the original Meta receipt: %s", marker)
					}
				}
				for _, marker := range []string{fixture.answer, "scoped-campaign", "legitimate-portal-reference"} {
					if !strings.Contains(result, marker) {
						t.Errorf("projection removed scoped data: %s", marker)
					}
				}
			}
			verifyJSON := func(t *testing.T, result any) {
				t.Helper()
				encoded, err := json.Marshal(result)
				if err != nil {
					t.Fatal(err)
				}
				verify(t, string(encoded))
			}

			t.Run("lead-detail", func(t *testing.T) {
				meta, err := scanLeadMeta(historyScopeRow{scan: func(dest ...any) error {
					*dest[0].(*string) = "meta-fixture"
					*dest[1].(*string) = historyPageTestLead
					*dest[9].(*pgtype.Text) = validText("scoped-campaign")
					*dest[11].(*string) = submission
					return nil
				}})
				if err != nil {
					t.Fatal(err)
				}
				verifyJSON(t, meta.RawPayload)
			})

			t.Run("activities", func(t *testing.T) {
				activity, err := scanActivity(historyScopeRow{scan: func(dest ...any) error {
					*dest[0].(*string) = "activity-fixture"
					*dest[1].(*string) = fixture.organizationID
					*dest[2].(*string) = historyPageTestLead
					*dest[4].(*string) = "lead_created"
					*dest[6].(*string) = submission
					return nil
				}})
				if err != nil {
					t.Fatal(err)
				}
				verifyJSON(t, activity.Metadata)
			})

			t.Run("legacy-history", func(t *testing.T) {
				lead, err := scanHistoryJSONObject(historyJSONRow{raw: []byte(`{"metadata":` + submission + `}`)})
				if err != nil {
					t.Fatal(err)
				}
				verifyJSON(t, lead)

				entries, err := scanHistoryJSONArray(historyJSONRow{raw: []byte(`[{"metadata":` + submission + `}]`)})
				if err != nil {
					t.Fatal(err)
				}
				verifyJSON(t, entries)
			})

			t.Run("paged-history", func(t *testing.T) {
				var leadMeta map[string]any
				if err := json.Unmarshal([]byte(submission), &leadMeta); err != nil {
					t.Fatal(err)
				}
				cursor := historyPageTestCursor()
				entry := historyPageTestRow(2, 1, cursor.OccurredAt)
				entry.Data["organization_id"] = fixture.organizationID
				entry.Data["metadata"] = leadMeta
				response, err := reconstructLeadHistoryPage(
					leadHistoryPageResult{Events: []leadHistoryPageRow{entry}, Lead: map[string]any{"id": historyPageTestLead}},
					fixture.organizationID, historyPageTestLead, cursor.SnapshotAt, 100,
				)
				if err != nil {
					t.Fatal(err)
				}
				verifyJSON(t, response.Data["activityEvents"])
			})

			t.Run("contact-export", func(t *testing.T) {
				contact, err := scanContact(historyScopeRow{scan: func(dest ...any) error {
					*dest[1].(*string) = historyPageTestLead
					*dest[len(dest)-2].(*pgtype.Text) = validText(submission)
					*dest[len(dest)-1].(*pgtype.Text) = validText(submission)
					return nil
				}})
				if err != nil {
					t.Fatal(err)
				}
				for _, projected := range []*string{contact.MetaPayloadJSON, contact.MetaRawPayloadJSON} {
					if projected == nil {
						t.Fatal("contact export lost its scoped Meta JSON")
					}
					verify(t, *projected)
				}
			})
		})
	}
}
