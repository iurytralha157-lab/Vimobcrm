// Package stagemovement moves leads between columns when something happens
// with them: the agent makes contact, the lead answers, a visit is scheduled,
// the lead stays silent for some time. Managers register one rule per trigger
// in each column; the worker evaluates what happened and moves the lead
// through the canonical board move, recording every decision.
package stagemovement

import (
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/pgvalue"
)

var (
	ErrInvalidInput = errors.New("invalid stage movement input")
	// ErrRuleRefused is a well-formed rule the columns do not allow: a loop, a
	// Won destination, an archived column. Its text is shown as it is.
	ErrRuleRefused     = errors.New("stage movement rule refused")
	ErrNotFound        = errors.New("stage movement rule not found")
	ErrRuleChanged     = errors.New("stage movement rule changed")
	ErrRuleExists      = errors.New("stage movement rule already exists for this trigger")
	ErrRuntimeNotReady = errors.New("stage movement runtime is not ready")
)

const (
	TriggerAgentContact         = "agent_contact"
	TriggerLeadMessage          = "lead_message"
	TriggerAppointmentScheduled = "appointment_scheduled"
	TriggerAppointmentCompleted = "appointment_completed"
	TriggerAppointmentNoShow    = "appointment_no_show"
	TriggerAppointmentCancelled = "appointment_cancelled"
	TriggerLeadSilent           = "lead_silent"
	// The lead was marked as won or lost, on the card or by entering a Won or
	// Lost column.
	TriggerDealWon  = "deal_won"
	TriggerDealLost = "deal_lost"

	// Who a rule warns: whoever is responsible for the lead, or one chosen person.
	NotifyAssignee = "assignee"
	NotifyUser     = "user"

	// A silence rule waits from 5 minutes to 365 days.
	MinimumWaitMinutes = 5
	MaximumWaitMinutes = 365 * 24 * 60

	maximumLostReasonLength = 300
)

// AIModule is the release, per organization, of the triggers that read the
// conversation with AI (super admin › organization › "Módulos liberados" ›
// "Movimentação IA"). The other triggers belong to every organization.
const AIModule = "stage_movement_ai"

// aiTriggers lists the triggers that depend on AI. None exists yet: a trigger
// added here is gated at once, a rule for it can only be turned on while the
// organization has the release.
var aiTriggers = map[string]bool{}

// RequiresAI says whether a trigger depends on the AI release.
func RequiresAI(triggerKind string) bool {
	return aiTriggers[triggerKind]
}

// aiReleaseProblem refuses turning on a rule whose trigger depends on AI in an
// organization without the release. Turning such a rule off is always allowed.
func aiReleaseProblem(triggerKind string, enabling, released bool) error {
	if enabling && RequiresAI(triggerKind) && !released {
		return refused("Este gatilho usa IA, e a movimentação com IA não está liberada para esta organização.")
	}
	return nil
}

// TriggerKinds lists every trigger in the order the screen shows them.
var TriggerKinds = []string{
	TriggerAgentContact,
	TriggerLeadMessage,
	TriggerAppointmentScheduled,
	TriggerAppointmentCompleted,
	TriggerAppointmentNoShow,
	TriggerAppointmentCancelled,
	TriggerLeadSilent,
	TriggerDealWon,
	TriggerDealLost,
}

// dealTrigger reports a trigger that fires on a closed lead. The value is the
// deal status the lead must have for the rule to apply.
func dealTrigger(kind string) (string, bool) {
	switch kind {
	case TriggerDealWon:
		return "won", true
	case TriggerDealLost:
		return "lost", true
	}
	return "", false
}

// pipelineTriggers are the triggers a rule of the whole pipeline may have:
// the ones that mean the same in any column. "The agent made contact" and
// "the lead answered" depend on where the lead is, so they stay per column.
var pipelineTriggers = map[string]bool{
	TriggerAppointmentScheduled: true,
	TriggerAppointmentCompleted: true,
	TriggerAppointmentNoShow:    true,
	TriggerAppointmentCancelled: true,
	TriggerLeadSilent:           true,
	TriggerDealWon:              true,
	TriggerDealLost:             true,
}

// Scope says what a rule belongs to: one column or one whole pipeline.
type Scope struct {
	StageID    string
	PipelineID string
}

// ParseScope reads the column or the pipeline of a request: exactly one.
func ParseScope(stageID, pipelineID string) (Scope, error) {
	stageID, pipelineID = strings.TrimSpace(stageID), strings.TrimSpace(pipelineID)
	if (stageID == "") == (pipelineID == "") {
		return Scope{}, invalid("informe a coluna ou o funil, um dos dois")
	}
	if stageID != "" {
		id, valid := normalizeUUID(stageID)
		if !valid {
			return Scope{}, invalid("stageId must be a UUID")
		}
		return Scope{StageID: id}, nil
	}
	id, valid := normalizeUUID(pipelineID)
	if !valid {
		return Scope{}, invalid("pipelineId must be a UUID")
	}
	return Scope{PipelineID: id}, nil
}

func validTriggerKind(value string) bool {
	for _, kind := range TriggerKinds {
		if kind == value {
			return true
		}
	}
	return false
}

type Rule struct {
	ID             string `json:"id"`
	OrganizationID string `json:"organization_id"`
	// A rule belongs to a column (stage_id) or to a whole pipeline (pipeline_id).
	StageID     *string `json:"stage_id"`
	PipelineID  *string `json:"pipeline_id"`
	TriggerKind string  `json:"trigger_kind"`
	// What the rule does. Every action is optional; a rule has at least one.
	TargetStageID       *string `json:"target_stage_id"`
	TargetStageName     string  `json:"target_stage_name"`
	TargetIsLost        bool    `json:"target_is_lost"`
	TargetAvailable     bool    `json:"target_available"`
	AssignUserID        *string `json:"assign_user_id"`
	AssignUserName      string  `json:"assign_user_name"`
	AssignUserAvailable bool    `json:"assign_user_available"`
	NotifyTarget        *string `json:"notify_target"`
	NotifyUserID        *string `json:"notify_user_id"`
	NotifyUserName      string  `json:"notify_user_name"`
	NotifyUserAvailable bool    `json:"notify_user_available"`
	AutomationID        *string `json:"automation_id"`
	AutomationName      string  `json:"automation_name"`
	AutomationAvailable bool    `json:"automation_available"`

	WaitMinutes *int       `json:"wait_minutes"`
	LostReason  *string    `json:"lost_reason"`
	IsEnabled   bool       `json:"is_enabled"`
	ActivatedAt *time.Time `json:"activated_at"`
	Revision    int64      `json:"revision"`
	MovedCount  int64      `json:"moved_count"`
	LastMovedAt *time.Time `json:"last_moved_at"`
	CreatedAt   time.Time  `json:"created_at"`
	UpdatedAt   time.Time  `json:"updated_at"`
}

type RulesEnvelope struct {
	Data             []Rule `json:"data"`
	RuntimeAvailable bool   `json:"runtime_available"`
	// OpenLeads is how many leads in progress the column (or the pipeline) has
	// now: what a silence rule turned on today would start watching.
	OpenLeads int64 `json:"open_leads"`
	// SilentHourlyLimit is how many leads one silence rule moves per hour.
	SilentHourlyLimit int `json:"silent_hourly_limit"`
}

type RuleEnvelope struct {
	Data             Rule `json:"data"`
	RuntimeAvailable bool `json:"runtime_available"`
}

// ActivityEntry is one decision of the worker, shown to the manager so every
// automatic action (and every refusal) can be audited.
type ActivityEntry struct {
	ID          string          `json:"id"`
	LeadID      string          `json:"lead_id"`
	LeadName    string          `json:"lead_name"`
	TriggerKind string          `json:"trigger_kind"`
	FromStageID string          `json:"from_stage_id"`
	ToStageID   *string         `json:"to_stage_id"`
	ToStageName string          `json:"to_stage_name"`
	Outcome     string          `json:"outcome"`
	Reason      *string         `json:"reason"`
	Details     ActivityDetails `json:"details"`
	OccurredAt  time.Time       `json:"occurred_at"`
	CreatedAt   time.Time       `json:"created_at"`
}

// ActivityDetails says what each action of an applied rule did. Names are the
// ones of that moment: this is a record, not a live view.
type ActivityDetails struct {
	AssignedUserID   string   `json:"assigned_user_id,omitempty"`
	AssignedUserName string   `json:"assigned_user_name,omitempty"`
	NotifiedNames    []string `json:"notified_names,omitempty"`
	AutomationID     string   `json:"automation_id,omitempty"`
	AutomationName   string   `json:"automation_name,omitempty"`
	ExecutionID      string   `json:"execution_id,omitempty"`
	// Problems lists the complementary actions (warning, automation) that did
	// not happen, by reason code. The rest of the rule was applied.
	Problems []string `json:"problems,omitempty"`
}

type ActivityEnvelope struct {
	Data []ActivityEntry `json:"data"`
}

type RuleRequest struct {
	StageID     string `json:"stage_id,omitempty"`
	PipelineID  string `json:"pipeline_id,omitempty"`
	TriggerKind string `json:"trigger_kind,omitempty"`
	// Empty or null means "this rule does not do that".
	TargetStageID    string  `json:"target_stage_id"`
	AssignUserID     string  `json:"assign_user_id"`
	NotifyTarget     string  `json:"notify_target"`
	NotifyUserID     string  `json:"notify_user_id"`
	AutomationID     string  `json:"automation_id"`
	WaitMinutes      *int    `json:"wait_minutes"`
	LostReason       *string `json:"lost_reason"`
	IsEnabled        *bool   `json:"is_enabled"`
	ExpectedRevision *int64  `json:"expected_revision,omitempty"`
}

type ruleInput struct {
	StageID          string
	PipelineID       string
	TriggerKind      string
	TargetStageID    string
	AssignUserID     string
	NotifyTarget     string
	NotifyUserID     string
	AutomationID     string
	WaitMinutes      *int
	LostReason       *string
	Enabled          bool
	ExpectedRevision int64
}

func invalid(message string) error {
	return fmt.Errorf("%w: %s", ErrInvalidInput, message)
}

// refused reports a rule the columns do not allow. The message is a complete
// sentence in Portuguese: it is shown to the manager who is saving.
func refused(message string) error {
	return fmt.Errorf("%w: %s", ErrRuleRefused, message)
}

// Validate checks the shape of the request. Rules that depend on the columns
// (same pipeline, Won or Lost destination, loops) are checked in the save
// transaction, where the columns are locked.
func (request RuleRequest) Validate(create bool) (ruleInput, error) {
	input := ruleInput{}
	optional := func(value, field string) (string, error) {
		value = strings.TrimSpace(value)
		if value == "" {
			return "", nil
		}
		id, valid := normalizeUUID(value)
		if !valid {
			return "", invalid(field + " must be a UUID")
		}
		return id, nil
	}
	var err error
	if input.TargetStageID, err = optional(request.TargetStageID, "target_stage_id"); err != nil {
		return ruleInput{}, err
	}
	if input.AssignUserID, err = optional(request.AssignUserID, "assign_user_id"); err != nil {
		return ruleInput{}, err
	}
	if input.AutomationID, err = optional(request.AutomationID, "automation_id"); err != nil {
		return ruleInput{}, err
	}
	if input.NotifyUserID, err = optional(request.NotifyUserID, "notify_user_id"); err != nil {
		return ruleInput{}, err
	}
	switch target := strings.TrimSpace(request.NotifyTarget); target {
	case "":
		input.NotifyUserID = ""
	case NotifyAssignee:
		input.NotifyTarget, input.NotifyUserID = target, ""
	case NotifyUser:
		if input.NotifyUserID == "" {
			return ruleInput{}, invalid("escolha quem será avisado")
		}
		input.NotifyTarget = target
	default:
		return ruleInput{}, invalid("notify_target must be assignee or user")
	}
	if input.TargetStageID == "" && input.AssignUserID == "" && input.NotifyTarget == "" && input.AutomationID == "" {
		return ruleInput{}, invalid("escolha pelo menos uma ação para a regra")
	}
	if request.IsEnabled == nil {
		return ruleInput{}, invalid("is_enabled is required")
	}
	input.Enabled = *request.IsEnabled

	if request.LostReason != nil {
		reason := strings.TrimSpace(*request.LostReason)
		if len([]rune(reason)) > maximumLostReasonLength {
			return ruleInput{}, invalid("o motivo da perda deve ter no máximo 300 caracteres")
		}
		if reason != "" {
			input.LostReason = &reason
		}
	}

	if create {
		scope, err := ParseScope(request.StageID, request.PipelineID)
		if err != nil {
			return ruleInput{}, err
		}
		kind := strings.TrimSpace(request.TriggerKind)
		if !validTriggerKind(kind) {
			return ruleInput{}, invalid("escolha um gatilho válido")
		}
		if scope.PipelineID != "" && !pipelineTriggers[kind] {
			return ruleInput{}, invalid("este gatilho só existe por coluna")
		}
		if request.ExpectedRevision != nil {
			return ruleInput{}, invalid("create does not accept expected_revision")
		}
		input.StageID, input.PipelineID, input.TriggerKind = scope.StageID, scope.PipelineID, kind
		if err := input.applyWait(request.WaitMinutes); err != nil {
			return ruleInput{}, err
		}
		if input.StageID != "" && input.StageID == input.TargetStageID {
			return ruleInput{}, invalid("escolha uma coluna diferente desta")
		}
		return input, nil
	}

	if request.StageID != "" || request.PipelineID != "" || request.TriggerKind != "" {
		return ruleInput{}, invalid("uma regra existente não muda de coluna, de funil nem de gatilho")
	}
	if request.ExpectedRevision == nil || *request.ExpectedRevision < 1 {
		return ruleInput{}, invalid("expected_revision is required")
	}
	input.ExpectedRevision = *request.ExpectedRevision
	// The trigger is known only after the rule is read; applyWait runs again there.
	input.WaitMinutes = request.WaitMinutes
	return input, nil
}

// applyWait accepts a waiting time only for the silence trigger.
func (input *ruleInput) applyWait(wait *int) error {
	if input.TriggerKind != TriggerLeadSilent {
		if wait != nil {
			return invalid("somente o gatilho de tempo sem resposta usa prazo")
		}
		input.WaitMinutes = nil
		return nil
	}
	if wait == nil || *wait < MinimumWaitMinutes || *wait > MaximumWaitMinutes {
		return invalid("o prazo deve ficar entre 5 minutos e 365 dias")
	}
	value := *wait
	input.WaitMinutes = &value
	return nil
}

func normalizeUUID(value string) (string, bool) {
	return pgvalue.NormalizeUUID(value)
}
