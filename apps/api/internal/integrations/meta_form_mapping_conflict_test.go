package integrations

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/metafields"
)

func TestMetaFormMappingConflictIncludesFields(t *testing.T) {
	request := httptest.NewRequest(http.MethodPost, "/v1/integrations/meta/form-configs", nil)
	response := httptest.NewRecorder()
	writeIntegrationError(response, request, &metafields.ConflictError{
		Conflicts: []metafields.Conflict{{Target: "name", Fields: []string{"full_name", "visit_answer"}}},
	})
	var envelope struct {
		Error httpserver.APIError   `json:"error"`
		Data  []metafields.Conflict `json:"data"`
	}
	if err := json.Unmarshal(response.Body.Bytes(), &envelope); err != nil {
		t.Fatal(err)
	}
	if response.Code != http.StatusConflict || envelope.Error.Code != "meta_form_mapping_conflict" ||
		len(envelope.Data) != 1 || envelope.Data[0].Target != "name" || len(envelope.Data[0].Fields) != 2 {
		t.Fatalf("unexpected conflict response: %d %+v", response.Code, envelope)
	}
}
