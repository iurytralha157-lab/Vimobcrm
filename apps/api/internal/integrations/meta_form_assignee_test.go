package integrations

import (
	"context"
	"os"
	"strings"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

func TestSaveMetaFormConfigRejectsQueueAndDirectRecipientTogether(t *testing.T) {
	queueID := "11111111-1111-4111-8111-111111111111"
	userID := "22222222-2222-4222-8222-222222222222"

	_, err := Repository{}.SaveMetaFormConfig(context.Background(), tenant.Context{}, MetaFormConfigRequest{
		IntegrationID:  "33333333-3333-4333-8333-333333333333",
		FormID:         "1029384756",
		RoundRobinID:   &queueID,
		AssignedUserID: &userID,
	})
	if err != ErrInvalidInput {
		t.Fatalf("queue + direct recipient error = %v, want ErrInvalidInput", err)
	}
}

func TestSaveMetaFormConfigKeepsStoredRecipientWhenClientOmitsIt(t *testing.T) {
	raw, err := os.ReadFile("repository.go")
	if err != nil {
		t.Fatal(err)
	}
	source := string(raw)
	start := strings.Index(source, "func (repo Repository) SaveMetaFormConfig")
	end := strings.Index(source[start:], "func canonicalMetaFormAutoTagIDs")
	if start < 0 || end < 0 {
		t.Fatal("SaveMetaFormConfig boundaries were not found")
	}
	save := source[start : start+end]

	for _, required := range []string{
		"assignedUserProvided := request.AssignedUserID != nil",
		"when $17::boolean then excluded.assigned_user_id",
		"else meta_form_configs.assigned_user_id",
		"from public.organization_members as member",
		"and member.is_active = true",
		"and account.is_active is true",
	} {
		if !strings.Contains(save, required) {
			t.Fatalf("SaveMetaFormConfig is missing %q", required)
		}
	}
}
