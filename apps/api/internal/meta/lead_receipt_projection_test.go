package meta

import (
	"encoding/json"
	"strings"
	"testing"
)

func TestMetaLeadAdsProjectionsUseOnlyTheRoutedSubmission(t *testing.T) {
	var receipt map[string]any
	if err := json.Unmarshal([]byte(`{
		"object": "page",
		"entry": [{
			"id": "shared-page",
			"changes": [
				{"field": "leadgen", "value": {
					"form_id": "form-a", "leadgen_id": "lead-a", "campaign_name": "campaign-a",
					"field_data": [{"name": "full_name", "values": ["Synthetic A"]}]
				}},
				{"field": "leadgen", "value": {
					"form_id": "form-b", "leadgen_id": "lead-b", "campaign_name": "campaign-b",
					"field_data": [{"name": "full_name", "values": ["Synthetic B"]}]
				}}
			],
			"messaging": [{"message": {"text": "unrelated-messaging-marker"}}]
		}]
	}`), &receipt); err != nil {
		t.Fatal(err)
	}

	changes := extractLeadgenChanges(receipt)
	if len(changes) != 2 {
		t.Fatalf("expected two provider submissions, got %d", len(changes))
	}

	repo := NewRepository(nil, Config{})
	for index, tc := range []struct {
		form, organization, name, campaign, otherName, otherCampaign string
	}{
		{"form-a", "organization-a", "Synthetic A", "campaign-a", "Synthetic B", "campaign-b"},
		{"form-b", "organization-b", "Synthetic B", "campaign-b", "Synthetic A", "campaign-a"},
	} {
		t.Run(tc.organization, func(t *testing.T) {
			change := changes[index]
			if change.PageID != "shared-page" || change.FormID != tc.form {
				t.Fatalf("wrong submission selected for organization %s", tc.organization)
			}
			integration := metaIntegration{ID: tc.organization + "-integration", OrganizationID: tc.organization}
			form := metaFormConfig{ID: tc.form, FormID: tc.form, OrganizationID: tc.organization, IntegrationID: integration.ID}
			details, err := repo.leadDetails(t.Context(), change, integration)
			if err != nil {
				t.Fatal(err)
			}
			lead := mapLeadData(details, change, integration, form)
			if lead.Name != tc.name {
				t.Fatalf("wrong form answer for organization %s", tc.organization)
			}

			metadata := jsonb(buildLeadMetadata(details, change, integration, form, lead))
			payload := leadMetaPayload(details, lead)
			for _, projection := range []string{metadata, payload} {
				for _, forbidden := range []string{tc.otherName, tc.otherCampaign, "unrelated-messaging-marker", "webhook_payload"} {
					if strings.Contains(projection, forbidden) {
						t.Fatalf("organization %s projection contains unrelated receipt data", tc.organization)
					}
				}
				for _, required := range []string{tc.name, tc.campaign} {
					if !strings.Contains(projection, required) {
						t.Fatalf("organization %s projection lost routed submission data", tc.organization)
					}
				}
			}
		})
	}

	for _, retained := range []string{"Synthetic A", "Synthetic B", "unrelated-messaging-marker"} {
		if !strings.Contains(jsonb(receipt), retained) {
			t.Fatal("projecting submissions changed the inbox receipt")
		}
	}
}
