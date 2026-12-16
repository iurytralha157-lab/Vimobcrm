package leads

import "testing"

func TestPushPayloadCarriesOrganizationAndNotification(t *testing.T) {
	leadID := "33333333-3333-4333-8333-333333333333"
	notification := pendingNotification{
		ID:             "11111111-1111-4111-8111-111111111111",
		OrganizationID: "22222222-2222-4222-8222-222222222222",
		LeadID:         &leadID,
		Title:          "Novo lead",
		Content:        "Maria chegou",
		Type:           "lead",
		TargetURL:      "/crm/pipelines?lead=" + leadID,
	}

	data := newPushPayload(notification).clickData()

	expected := map[string]string{
		"type":            "lead",
		"lead_id":         leadID,
		"target_url":      "/crm/pipelines?lead=" + leadID,
		"organization_id": notification.OrganizationID,
		"notification_id": notification.ID,
	}
	if len(data) != len(expected) {
		t.Fatalf("clickData = %v, want %v", data, expected)
	}
	for key, want := range expected {
		if data[key] != want {
			t.Fatalf("clickData[%q] = %q, want %q", key, data[key], want)
		}
	}
}

func TestPushPayloadFallsBackToTypeDestination(t *testing.T) {
	notification := pendingNotification{
		ID:             "11111111-1111-4111-8111-111111111111",
		OrganizationID: "22222222-2222-4222-8222-222222222222",
		Type:           "info",
	}

	payload := newPushPayload(notification)

	if payload.TargetURL != notificationTargetURL(notification) || payload.TargetURL == "" {
		t.Fatalf("TargetURL = %q, want the type destination %q", payload.TargetURL, notificationTargetURL(notification))
	}
	if payload.clickData()["lead_id"] != "" {
		t.Fatalf("lead_id must be empty without a lead")
	}
}
