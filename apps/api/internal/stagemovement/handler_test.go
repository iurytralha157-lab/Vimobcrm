package stagemovement

import (
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"testing"
)

// The manager must read why a rule was refused: the screen cannot know
// beforehand that it closes a loop. Other answers keep their own texts.
func TestWriteErrorKeepsTheReasonOfARefusedRule(t *testing.T) {
	for _, tc := range []struct {
		name    string
		err     error
		status  int
		code    string
		message string
	}{
		{"loop", refused("Essa regra faria o lead ficar indo e voltando entre as colunas."), http.StatusUnprocessableEntity,
			"stage_movement_rule_refused", "Essa regra faria o lead ficar indo e voltando entre as colunas."},
		{"another rule of the trigger", ErrRuleExists, http.StatusConflict,
			"stage_movement_rule_exists", "Esta coluna já tem uma regra para esse gatilho. Edite a regra existente."},
		{"stale revision", ErrRuleChanged, http.StatusConflict,
			"stage_movement_rule_changed", "Esta regra foi alterada por outra pessoa. Atualize a tela e revise antes de salvar."},
		{"malformed request", invalid("stage_id is required and must be a UUID"), http.StatusBadRequest,
			"invalid_stage_movement_input", "Os dados informados são inválidos. Revise os campos e tente novamente."},
	} {
		t.Run(tc.name, func(t *testing.T) {
			recorder := httptest.NewRecorder()
			writeError(recorder, httptest.NewRequest(http.MethodPost, "/v1/stage-movement-rules", nil), tc.err)
			var body struct {
				Error struct {
					Code    string `json:"code"`
					Message string `json:"message"`
				} `json:"error"`
			}
			if err := json.Unmarshal(recorder.Body.Bytes(), &body); err != nil {
				t.Fatal(err)
			}
			if recorder.Code != tc.status || body.Error.Code != tc.code || body.Error.Message != tc.message {
				t.Fatalf("status %d code %q message %q", recorder.Code, body.Error.Code, body.Error.Message)
			}
		})
	}
}
