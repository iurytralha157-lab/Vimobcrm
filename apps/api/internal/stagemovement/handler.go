package stagemovement

import (
	"errors"
	"net/http"
	"strconv"
	"strings"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type Handler struct {
	repo Repository
}

func NewHandler(repo Repository) Handler {
	return Handler{repo: repo}
}

func (handler Handler) ListRules(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	scope, err := ParseScope(r.URL.Query().Get("stageId"), r.URL.Query().Get("pipelineId"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	rules, err := handler.repo.List(r.Context(), tenantContext, scope)
	if err != nil {
		writeError(w, r, err)
		return
	}
	available, err := handler.repo.RuntimeAvailable(r.Context())
	if err != nil {
		writeError(w, r, err)
		return
	}
	openLeads, err := handler.repo.OpenLeads(r.Context(), tenantContext, scope)
	if err != nil {
		writeError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, RulesEnvelope{Data: rules, RuntimeAvailable: available, OpenLeads: openLeads, SilentHourlyLimit: maximumSilentMovesPerRuleHour})
}

func (handler Handler) CreateRule(w http.ResponseWriter, r *http.Request) {
	handler.saveRule(w, r, true)
}

func (handler Handler) UpdateRule(w http.ResponseWriter, r *http.Request) {
	handler.saveRule(w, r, false)
}

func (handler Handler) saveRule(w http.ResponseWriter, r *http.Request, create bool) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	var request RuleRequest
	if err := httpserver.DecodeJSON(w, r, &request, 16<<10); err != nil {
		return
	}
	input, err := request.Validate(create)
	if err != nil {
		writeError(w, r, err)
		return
	}
	var rule Rule
	status := http.StatusOK
	if create {
		status = http.StatusCreated
		rule, err = handler.repo.Create(r.Context(), tenantContext, input)
	} else {
		rule, err = handler.repo.Update(r.Context(), tenantContext, r.PathValue("id"), input)
	}
	if err != nil {
		writeError(w, r, err)
		return
	}
	available, err := handler.repo.RuntimeAvailable(r.Context())
	if err != nil {
		// The rule is saved; only the availability hint could not be read.
		available = false
	}
	httpserver.WriteJSON(w, status, RuleEnvelope{Data: rule, RuntimeAvailable: available})
}

func (handler Handler) ListActivity(w http.ResponseWriter, r *http.Request) {
	tenantContext, ok := tenant.RequireOrganizationContext(w, r)
	if !ok {
		return
	}
	limit, _ := strconv.Atoi(r.URL.Query().Get("limit"))
	scope, err := ParseScope(r.URL.Query().Get("stageId"), r.URL.Query().Get("pipelineId"))
	if err != nil {
		writeError(w, r, err)
		return
	}
	entries, err := handler.repo.ListActivity(r.Context(), tenantContext, scope, limit)
	if err != nil {
		writeError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, ActivityEnvelope{Data: entries})
}

func writeError(w http.ResponseWriter, r *http.Request, err error) {
	switch {
	case errors.Is(err, ErrRuleChanged):
		httpserver.WriteError(w, r, http.StatusConflict, "stage_movement_rule_changed", "Esta regra foi alterada por outra pessoa. Atualize a tela e revise antes de salvar.")
	case errors.Is(err, ErrRuleExists):
		httpserver.WriteError(w, r, http.StatusConflict, "stage_movement_rule_exists", "Já existe uma regra para esse gatilho aqui. Edite a regra existente.")
	case errors.Is(err, ErrRuntimeNotReady):
		httpserver.WriteError(w, r, http.StatusServiceUnavailable, "stage_movement_unavailable", "A movimentação automática ainda não está disponível neste ambiente. A regra não foi ligada.")
	case errors.Is(err, ErrRuleRefused):
		// The reason is the answer: the screen cannot know beforehand that a rule
		// closes a loop or that the destination was archived a moment ago.
		httpserver.WriteError(w, r, http.StatusUnprocessableEntity, "stage_movement_rule_refused", strings.TrimPrefix(err.Error(), ErrRuleRefused.Error()+": "))
	case errors.Is(err, ErrInvalidInput):
		// A malformed request; the screen validates these fields before sending.
		httpserver.WriteError(w, r, http.StatusBadRequest, "invalid_stage_movement_input", "Invalid stage movement rule.")
	case errors.Is(err, ErrNotFound):
		httpserver.WriteError(w, r, http.StatusNotFound, "stage_movement_rule_not_found", "A regra, a coluna ou o funil não foi encontrado.")
	case errors.Is(err, tenant.ErrOrganizationAccessDenied):
		httpserver.WriteError(w, r, http.StatusForbidden, "permission_denied", "You do not have permission to perform this action.")
	default:
		httpserver.WriteError(w, r, http.StatusInternalServerError, "stage_movement_operation_failed", "Não foi possível concluir a operação.")
	}
}
