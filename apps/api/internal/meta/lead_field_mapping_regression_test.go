package meta

import (
	"slices"
	"testing"
)

func TestLegacyMetaMappingPrefersCanonicalIdentityRegardlessOfOrder(t *testing.T) {
	field := func(name, answer string) any {
		return map[string]any{"name": name, "values": []any{answer}}
	}
	fields := []any{
		field("full_name", "Fixture Contact"),
		field("visit_answer", "Yes"),
		field("email", "fixture@example.invalid"),
		field("secondary_email", "other@example.invalid"),
		field("phone_number", "(11) 4000-2468"),
		field("alternate_phone", "(11) 4000-1357"),
	}
	config := metaFormConfig{FieldMapping: map[string]string{
		"full_name": "name", "visit_answer": "name",
		"email": "email", "secondary_email": "email",
		"phone_number": "phone", "alternate_phone": "phone",
	}}
	for i := 0; i < 2; i++ {
		lead := mapLeadData(map[string]any{"field_data": fields}, leadgenChange{}, metaIntegration{}, config)
		if lead.Name != "Fixture Contact" || !lead.NameFromProvider ||
			lead.Email == nil || *lead.Email != "fixture@example.invalid" ||
			lead.Phone == nil || *lead.Phone != "+551140002468" {
			t.Fatalf("pass %d selected an unexpected identity", i)
		}
		if !slices.Equal(lead.MappingReview, []string{"email", "name", "phone"}) || len(lead.RawFields) != len(fields) {
			t.Fatalf("pass %d did not retain all answers and mark conflicted targets", i)
		}
		slices.Reverse(fields)
	}
}

func TestLegacyMetaMappingWithoutPreferredIdentityWaitsForReview(t *testing.T) {
	details := map[string]any{"field_data": []any{
		map[string]any{"name": "custom_a", "values": []any{"Fixture Name"}},
		map[string]any{"name": "custom_b", "values": []any{"Visit"}},
	}}
	integration := metaIntegration{FieldMapping: map[string]string{"custom_a": "name"}}
	form := metaFormConfig{FieldMapping: map[string]string{"custom_b": "name"}, DefaultValues: map[string]any{"name": "Fallback"}}
	lead := mapLeadData(details, leadgenChange{}, integration, form)
	if lead.NameFromProvider || !slices.Contains(lead.MappingReview, "name") ||
		classifyMetaLeadIntake(details, nil, lead) != metaLeadIntakeWaitForIdentity {
		t.Fatal("ambiguous identity should stay pending instead of turning a fallback into a CRM contact")
	}
}
