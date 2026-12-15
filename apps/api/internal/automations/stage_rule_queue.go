package automations

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

// Outcomes of QueueForStageRule. Anything but StageRuleStarted is a business
// reason not to start, never a retryable failure.
const (
	StageRuleStarted               = "started"
	StageRuleAutomationUnavailable = "automation_unavailable"
	StageRuleAlreadyRunning        = "automation_already_running"
	StageRuleRuntimeUnavailable    = "automation_runtime_unavailable"
)

type StageRuleQueue struct {
	Outcome        string
	ExecutionID    string
	AutomationName string
}

// QueueForStageRule queues an automation for a lead on behalf of a rule of the
// column. The account needs the automations module: without it the answer is
// "automation unavailable". It writes the same execution row as Start (the "start" button of an
// automation), inside the caller's transaction: the execution exists only if
// the rule that asked for it commits. The caller checks who the rule runs as
// and calls WakeRuntime after the commit.
func (repo Repository) QueueForStageRule(ctx context.Context, tx pgx.Tx, organizationID, automationID, leadID string) (StageRuleQueue, error) {
	organizationID, validOrganization := normalizeUUID(organizationID)
	automationID, validAutomation := normalizeUUID(automationID)
	leadID, validLead := normalizeUUID(leadID)
	if !validOrganization || !validAutomation || !validLead {
		return StageRuleQueue{}, ErrInvalidInput
	}
	if !repo.functions.isConfigured() {
		return StageRuleQueue{Outcome: StageRuleRuntimeUnavailable}, nil
	}
	result := StageRuleQueue{}
	var flowVersionID, firstNodeKey string
	err := tx.QueryRow(ctx, `
		select a.name, fv.id::text, fv.first_node_key
		from public.automations a
		join public.automation_flow_versions fv on fv.id = a.active_flow_version_id
		where a.organization_id = $1::uuid
		  and a.id = $2::uuid
		  and a.is_active = true
		  and fv.organization_id = a.organization_id
		  and exists (
		    select 1 from public.organization_modules module
		    where module.organization_id = a.organization_id
		      and lower(trim(module.module_name)) = 'automations' and module.is_enabled)
		for share of a
	`, organizationID, automationID).Scan(&result.AutomationName, &flowVersionID, &firstNodeKey)
	if errors.Is(err, pgx.ErrNoRows) {
		result.Outcome = StageRuleAutomationUnavailable
		return result, nil
	}
	if err != nil {
		return StageRuleQueue{}, err
	}
	// The conversation the lead talks in, when there is one: message steps of
	// the automation need it.
	var conversationID string
	err = tx.QueryRow(ctx, `
		select id::text
		from public.whatsapp_conversations
		where organization_id = $1::uuid and lead_id = $2::uuid
		  and deleted_at is null and retired_at is null
		order by last_message_at desc nulls last, created_at desc
		limit 1
	`, organizationID, leadID).Scan(&conversationID)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return StageRuleQueue{}, err
	}
	executionData, err := json.Marshal(map[string]any{
		"trigger_data": map[string]any{
			"lead_id":         leadID,
			"conversation_id": conversationID,
		},
		"variables": map[string]any{},
	})
	if err != nil {
		return StageRuleQueue{}, err
	}
	err = tx.QueryRow(ctx, `
		insert into public.automation_executions (
			automation_id,
			flow_version_id,
			lead_id,
			conversation_id,
			organization_id,
			current_node_key,
			status,
			started_at,
			execution_data
		)
		select $1::uuid, $2::uuid, lead.id, nullif($4, '')::uuid, lead.organization_id, $6, 'queued', now(), $7::jsonb
		from public.leads lead
		where lead.id = $3::uuid and lead.organization_id = $5::uuid
		returning id::text
	`, automationID, flowVersionID, leadID, conversationID, organizationID, firstNodeKey, string(executionData)).Scan(&result.ExecutionID)
	if errors.Is(err, pgx.ErrNoRows) {
		result.Outcome = StageRuleAutomationUnavailable
		return result, nil
	}
	var pgError *pgconn.PgError
	if errors.As(err, &pgError) && pgError.Code == "23505" && pgError.ConstraintName == "automation_executions_active_lead_uidx" {
		// The statement failed, so the caller discards this attempt; the lead
		// already runs this same automation.
		result.Outcome = StageRuleAlreadyRunning
		return result, nil
	}
	if err != nil {
		return StageRuleQueue{}, err
	}
	result.Outcome = StageRuleStarted
	return result, nil
}

// WakeRuntime tells the automation worker there is something queued. Call it
// after the transaction that queued the execution commits.
func (repo Repository) WakeRuntime() {
	repo.signalRuntimeWake()
}
