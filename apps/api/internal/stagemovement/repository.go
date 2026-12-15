package stagemovement

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
	dbpkg "github.com/vimob-crm/vimob-crm/packages/db"
)

type Repository struct {
	db             *dbpkg.Postgres
	runtimeEnabled bool
	mover          Mover
	assigner       Assigner
	starter        AutomationStarter
	actorCheck     ActorCheck
}

func NewRepository(db *dbpkg.Postgres) Repository {
	return Repository{db: db}
}

// WithRuntime records whether this API process runs the worker. Without it a
// rule can be saved disabled but not enabled: an enabled rule that nothing
// evaluates would look like it works.
func (repo Repository) WithRuntime(enabled bool) Repository {
	repo.runtimeEnabled = enabled
	return repo
}

// Movement rules are part of every organization: no module gates them. Only
// the "start an automation" action depends on the automations module.
func canManageRules(tenantContext tenant.Context) bool {
	return tenantContext.IsSuperAdmin ||
		tenantContext.HasRole("owner", "admin") ||
		tenantContext.HasPermission(permissions.PipelineManage) ||
		tenantContext.HasPermission(permissions.AutomationsManage)
}

func canViewRules(tenantContext tenant.Context) bool {
	return canManageRules(tenantContext) || tenantContext.HasPermission(permissions.AutomationsView)
}

func canSeeLeadNames(tenantContext tenant.Context) bool {
	return tenantContext.IsSuperAdmin ||
		tenantContext.HasRole("owner", "admin") ||
		tenantContext.HasPermission(permissions.LeadViewAll)
}

const runtimeReadySQL = `select
 to_regclass('private.stage_movement_rules') is not null
 and to_regclass('private.stage_movement_signals') is not null
 and to_regclass('private.stage_movement_log') is not null`

// RuntimeAvailable tells the screen whether an enabled rule is really
// evaluated here: the worker is on, the mover is wired and the tables exist.
func (repo Repository) RuntimeAvailable(ctx context.Context) (bool, error) {
	if !repo.runtimeEnabled || repo.mover == nil {
		return false, nil
	}
	return repo.tablesReady(ctx)
}

func (repo Repository) tablesReady(ctx context.Context) (bool, error) {
	var ready bool
	err := repo.db.Pool().QueryRow(ctx, runtimeReadySQL).Scan(&ready)
	return ready, err
}

// activeMemberSQL is the same test the board applies before handing a lead to
// someone: the person belongs to the account and is active in it.
const activeMemberJoin = ` left join public.users %[1]s on %[1]s.id = rule.%[2]s
 left join public.organization_members %[1]s_member on %[1]s_member.organization_id = rule.organization_id
   and %[1]s_member.user_id = rule.%[2]s and %[1]s_member.is_active and %[1]s_member.deleted_at is null
   and coalesce(%[1]s.is_active, false)`

var ruleSelectSQL = `select rule.id::text, rule.organization_id::text, rule.stage_id::text, rule.pipeline_id::text, rule.trigger_kind,
 rule.target_stage_id::text, coalesce(target.name, ''), coalesce(target.is_lost, false),
 (rule.target_stage_id is null or (coalesce(target.is_active, false) and coalesce(stage.is_active, true)
   and target.pipeline_id = coalesce(stage.pipeline_id, rule.pipeline_id)
   and (not coalesce(target.is_won, false) or rule.trigger_kind = 'deal_won'))),
 rule.assign_user_id::text, coalesce(assignee.name, ''),
 (rule.assign_user_id is null or assignee_member.user_id is not null),
 rule.notify_target, rule.notify_user_id::text, coalesce(warned.name, ''),
 (rule.notify_target is distinct from 'user' or warned_member.user_id is not null),
 rule.automation_id::text, coalesce(flow.name, ''),
 (rule.automation_id is null or (coalesce(flow.is_active, false) and flow.active_flow_version_id is not null
   and ` + automationsModuleEnabled + `)),
 rule.wait_minutes, rule.lost_reason, rule.is_enabled, rule.activated_at, rule.revision,
 coalesce(stats.moved, 0), stats.last_moved_at, rule.created_at, rule.updated_at
 from private.stage_movement_rules rule
 left join public.stages stage on stage.id = rule.stage_id and stage.organization_id = rule.organization_id
 left join public.stages target on target.id = rule.target_stage_id and target.organization_id = rule.organization_id` +
	fmt.Sprintf(activeMemberJoin, "assignee", "assign_user_id") +
	fmt.Sprintf(activeMemberJoin, "warned", "notify_user_id") + `
 left join public.automations flow on flow.id = rule.automation_id and flow.organization_id = rule.organization_id
 left join lateral (
   select count(*) as moved, max(log.created_at) as last_moved_at
   from private.stage_movement_log log
   where log.rule_id = rule.id and log.outcome = 'moved'
 ) stats on true`

type rowScanner interface {
	Scan(dest ...any) error
}

func scanRule(row rowScanner) (Rule, error) {
	var rule Rule
	err := row.Scan(&rule.ID, &rule.OrganizationID, &rule.StageID, &rule.PipelineID, &rule.TriggerKind,
		&rule.TargetStageID, &rule.TargetStageName, &rule.TargetIsLost, &rule.TargetAvailable,
		&rule.AssignUserID, &rule.AssignUserName, &rule.AssignUserAvailable,
		&rule.NotifyTarget, &rule.NotifyUserID, &rule.NotifyUserName, &rule.NotifyUserAvailable,
		&rule.AutomationID, &rule.AutomationName, &rule.AutomationAvailable,
		&rule.WaitMinutes, &rule.LostReason, &rule.IsEnabled, &rule.ActivatedAt, &rule.Revision,
		&rule.MovedCount, &rule.LastMovedAt, &rule.CreatedAt, &rule.UpdatedAt)
	return rule, err
}

// scopeFilter is the WHERE of a column or of a pipeline, for the rule table
// aliased as "rule". The pipeline lists only its own rules, never the rules of
// its columns.
func scopeFilter(scope Scope) (string, string) {
	if scope.StageID != "" {
		return "rule.stage_id = $2::uuid", scope.StageID
	}
	return "rule.stage_id is null and rule.pipeline_id = $2::uuid", scope.PipelineID
}

func (repo Repository) List(ctx context.Context, tenantContext tenant.Context, scope Scope) ([]Rule, error) {
	if !canViewRules(tenantContext) {
		return nil, tenant.ErrOrganizationAccessDenied
	}
	organizationID, validOrganization := normalizeUUID(tenantContext.OrganizationID)
	if !validOrganization {
		return nil, tenant.ErrOrganizationAccessDenied
	}
	filter, id := scopeFilter(scope)
	rows, err := repo.db.Pool().Query(ctx, ruleSelectSQL+`
 where rule.organization_id = $1::uuid and `+filter+`
 order by array_position($3::text[], rule.trigger_kind), rule.created_at`, organizationID, id, TriggerKinds)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	rules := []Rule{}
	for rows.Next() {
		rule, err := scanRule(rows)
		if err != nil {
			return nil, err
		}
		rules = append(rules, rule)
	}
	return rules, rows.Err()
}

// OpenLeads counts the leads in progress of a column or of a pipeline, so the
// screen can say how many leads a silence rule would start watching.
func (repo Repository) OpenLeads(ctx context.Context, tenantContext tenant.Context, scope Scope) (int64, error) {
	if !canViewRules(tenantContext) {
		return 0, tenant.ErrOrganizationAccessDenied
	}
	organizationID, validOrganization := normalizeUUID(tenantContext.OrganizationID)
	if !validOrganization {
		return 0, tenant.ErrOrganizationAccessDenied
	}
	column, id := "stage_id", scope.StageID
	if scope.StageID == "" {
		column, id = "pipeline_id", scope.PipelineID
	}
	var count int64
	err := repo.db.Pool().QueryRow(ctx, `select count(*) from public.leads
 where organization_id = $1::uuid and `+column+` = $2::uuid and deal_status = 'open'`, organizationID, id).Scan(&count)
	return count, err
}

type stageFacts struct {
	PipelineID string
	IsWon      bool
	IsLost     bool
	IsActive   bool
	// WholePipeline marks the source of a rule of the pipeline: no column.
	WholePipeline bool
}

// lockStage reads a column of this organization and keeps it from being
// archived or moved to another pipeline until the save commits.
func lockStage(ctx context.Context, tx pgx.Tx, organizationID, stageID string) (stageFacts, error) {
	var facts stageFacts
	err := tx.QueryRow(ctx, `select pipeline_id::text, coalesce(is_won, false), coalesce(is_lost, false), coalesce(is_active, true)
 from public.stages where organization_id = $1::uuid and id = $2::uuid for share`, organizationID, stageID).Scan(&facts.PipelineID, &facts.IsWon, &facts.IsLost, &facts.IsActive)
	if errors.Is(err, pgx.ErrNoRows) {
		return stageFacts{}, ErrNotFound
	}
	return facts, err
}

// lockPipeline reads a pipeline of this organization for a rule of the whole
// pipeline. The facts it returns stand for "any column in progress".
func lockPipeline(ctx context.Context, tx pgx.Tx, organizationID, pipelineID string) (stageFacts, error) {
	var active bool
	err := tx.QueryRow(ctx, `select coalesce(is_active, true)
 from public.pipelines where organization_id = $1::uuid and id = $2::uuid for share`, organizationID, pipelineID).Scan(&active)
	if errors.Is(err, pgx.ErrNoRows) {
		return stageFacts{}, ErrNotFound
	}
	if err != nil {
		return stageFacts{}, err
	}
	return stageFacts{PipelineID: pipelineID, IsActive: active, WholePipeline: true}, nil
}

// lockSource locks what the rule belongs to: its column or its pipeline.
func lockSource(ctx context.Context, tx pgx.Tx, organizationID string, input ruleInput) (stageFacts, error) {
	if input.StageID != "" {
		return lockStage(ctx, tx, organizationID, input.StageID)
	}
	return lockPipeline(ctx, tx, organizationID, input.PipelineID)
}

// validateStages applies the rules that depend on the columns. target is nil
// when the rule does not move the lead.
func validateStages(source stageFacts, target *stageFacts, input *ruleInput) error {
	dealStatus, closedLead := dealTrigger(input.TriggerKind)
	if !source.IsActive {
		if source.WholePipeline {
			return refused("Este funil está arquivado. Reative o funil para configurar as regras.")
		}
		return refused("Esta coluna está arquivada. Reative a coluna para configurar as regras.")
	}
	if source.WholePipeline && !pipelineTriggers[input.TriggerKind] {
		return refused("Este gatilho só existe por coluna.")
	}
	if (source.IsWon || source.IsLost) && !closedLead {
		return refused("Em colunas de Ganho e Perdido só valem os gatilhos de lead marcado como ganho ou como perdido.")
	}
	if target == nil {
		input.LostReason = nil
		return nil
	}
	if !target.IsActive {
		return refused("A coluna de destino não existe mais ou está arquivada. Escolha outra coluna.")
	}
	if target.PipelineID != source.PipelineID {
		if source.WholePipeline {
			return refused("A coluna de destino precisa ser deste funil.")
		}
		return refused("A coluna de destino precisa ser da mesma pipeline.")
	}
	if closedLead {
		// The rule never changes the result of the deal: it only puts a lead
		// that is already won or lost in the right place.
		if (source.IsWon || source.IsLost) && (source.IsWon != target.IsWon || source.IsLost != target.IsLost) {
			return refused("Tirar o lead de uma coluna de Ganho ou Perdido reabre o negócio. Isso continua sendo feito por uma pessoa.")
		}
		if dealStatus == "won" && target.IsLost {
			return refused("Um lead ganho não pode ser movido para uma coluna de Perdido.")
		}
		if dealStatus == "lost" && target.IsWon {
			return refused("Um lead perdido não pode ser movido para uma coluna de Ganho.")
		}
		input.LostReason = nil
		return nil
	}
	if target.IsWon {
		return refused("A coluna de destino não pode ser de Ganho. O ganho continua sendo marcado por uma pessoa.")
	}
	if target.IsLost && input.LostReason == nil {
		return refused("Informe o motivo da perda para mover leads para uma coluna de Perdido.")
	}
	if !target.IsLost {
		input.LostReason = nil
	}
	return nil
}

// validateActions checks, inside the save transaction, everything a rule
// points to: the destination column, the people and the automation. A
// reference to another account is always refused; a person or automation that
// is merely inactive only blocks turning the rule on.
// hasAutomations says whether the account has the automations module, which
// only the "start an automation" action needs.
func validateActions(ctx context.Context, tx pgx.Tx, organizationID, ruleID string, source stageFacts, input *ruleInput, hasAutomations bool) error {
	if input.TargetStageID != "" && input.TargetStageID == input.StageID {
		return refused("Escolha uma coluna de destino diferente desta.")
	}
	var target *stageFacts
	if input.TargetStageID != "" {
		facts, err := lockStage(ctx, tx, organizationID, input.TargetStageID)
		if errors.Is(err, ErrNotFound) {
			return refused("A coluna de destino não existe mais ou está arquivada. Escolha outra coluna.")
		}
		if err != nil {
			return err
		}
		target = &facts
	}
	for _, person := range []struct{ id, missing, inactive string }{
		{input.AssignUserID, "A pessoa escolhida para receber os leads não faz parte desta conta.", "A pessoa escolhida para receber os leads está inativa. Escolha outra pessoa."},
		{input.NotifyUserID, "A pessoa escolhida para ser avisada não faz parte desta conta.", "A pessoa escolhida para ser avisada está inativa. Escolha outra pessoa."},
	} {
		if person.id == "" {
			continue
		}
		var active bool
		err := tx.QueryRow(ctx, `select member.is_active and member.deleted_at is null and account.is_active
 from public.organization_members member join public.users account on account.id = member.user_id
 where member.organization_id = $1::uuid and member.user_id = $2::uuid for share of member`, organizationID, person.id).Scan(&active)
		if errors.Is(err, pgx.ErrNoRows) {
			return refused(person.missing)
		}
		if err != nil {
			return err
		}
		if input.Enabled && !active {
			return refused(person.inactive)
		}
	}
	if input.AutomationID != "" {
		if input.Enabled && !hasAutomations {
			return refused("Iniciar automação depende do módulo Automações, que não está liberado para esta organização. Tire a automação da regra.")
		}
		var active bool
		err := tx.QueryRow(ctx, `select coalesce(is_active, false) and active_flow_version_id is not null
 from public.automations where organization_id = $1::uuid and id = $2::uuid for share`, organizationID, input.AutomationID).Scan(&active)
		if errors.Is(err, pgx.ErrNoRows) {
			return refused("A automação escolhida não existe mais nesta conta. Escolha outra automação.")
		}
		if err != nil {
			return err
		}
		if input.Enabled && !active {
			return refused("A automação escolhida está desligada. Ligue a automação ou escolha outra.")
		}
	}
	// A rule may always be turned off, even when its columns no longer accept it.
	if !input.Enabled {
		if target == nil || !target.IsLost {
			input.LostReason = nil
		}
		return nil
	}
	if err := validateStages(source, target, input); err != nil {
		return err
	}
	if target == nil {
		return nil
	}
	return validateNoCycle(ctx, tx, organizationID, ruleID, source.PipelineID, *input)
}

// movementMap is what the enabled rules of one trigger do in one pipeline:
// the destination of each column that has its own rule, and the destination
// of the rule of the pipeline, which answers for every other column.
type movementMap struct {
	columns  map[string]string
	pipeline string
	// closing lists the Won and Lost columns. A rule never takes a lead out of
	// one of them, so a walk ends there.
	closing map[string]bool
}

func (movement movementMap) next(stage string) string {
	if movement.closing[stage] {
		return ""
	}
	if target, own := movement.columns[stage]; own {
		return target
	}
	if movement.pipeline != "" && movement.pipeline != stage {
		return movement.pipeline
	}
	return ""
}

// createsCycle follows the rules from every column they start in. A walk that
// comes back to a column it already left means leads would go round and round.
func (movement movementMap) createsCycle(stages []string) bool {
	for _, start := range stages {
		seen := map[string]bool{start: true}
		for current := movement.next(start); current != ""; current = movement.next(current) {
			if seen[current] {
				return true
			}
			seen[current] = true
		}
	}
	return false
}

func validateNoCycle(ctx context.Context, tx pgx.Tx, organizationID, ruleID, pipelineID string, input ruleInput) error {
	movement := movementMap{columns: map[string]string{}, closing: map[string]bool{}}
	stages := []string{}
	rows, err := tx.Query(ctx, `select id::text, coalesce(is_won, false) or coalesce(is_lost, false)
 from public.stages where organization_id = $1::uuid and pipeline_id = $2::uuid and coalesce(is_active, true)`, organizationID, pipelineID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var id string
		var closing bool
		if err := rows.Scan(&id, &closing); err != nil {
			rows.Close()
			return err
		}
		stages = append(stages, id)
		if closing {
			movement.closing[id] = true
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	rows, err = tx.Query(ctx, `select rule.stage_id::text, rule.target_stage_id::text
 from private.stage_movement_rules rule
 left join public.stages stage on stage.id = rule.stage_id and stage.organization_id = rule.organization_id
 where rule.organization_id = $1::uuid and rule.trigger_kind = $2 and rule.is_enabled
   and rule.target_stage_id is not null and ($3::uuid is null or rule.id <> $3::uuid)
   and coalesce(stage.pipeline_id, rule.pipeline_id) = $4::uuid`, organizationID, input.TriggerKind, nullableUUID(ruleID), pipelineID)
	if err != nil {
		return err
	}
	for rows.Next() {
		var from *string
		var to string
		if err := rows.Scan(&from, &to); err != nil {
			rows.Close()
			return err
		}
		if from == nil {
			movement.pipeline = to
		} else {
			movement.columns[*from] = to
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if input.StageID == "" {
		movement.pipeline = input.TargetStageID
	} else {
		movement.columns[input.StageID] = input.TargetStageID
	}
	if movement.createsCycle(stages) {
		return refused("Essa regra faria o lead ficar indo e voltando entre as colunas. Escolha outro destino ou desligue a regra da outra coluna.")
	}
	return nil
}

func nullableText(value string) any {
	if value == "" {
		return nil
	}
	return value
}

func nullableUUID(value string) any {
	if normalized, ok := normalizeUUID(value); ok {
		return normalized
	}
	return nil
}

func (repo Repository) beginSave(ctx context.Context, tenantContext tenant.Context, enabling bool) (string, string, error) {
	if !canManageRules(tenantContext) {
		return "", "", tenant.ErrOrganizationAccessDenied
	}
	organizationID, validOrganization := normalizeUUID(tenantContext.OrganizationID)
	userID, validUser := normalizeUUID(tenantContext.UserID)
	if !validOrganization || !validUser {
		return "", "", tenant.ErrOrganizationAccessDenied
	}
	if enabling {
		available, err := repo.RuntimeAvailable(ctx)
		if err != nil {
			return "", "", err
		}
		if !available {
			return "", "", ErrRuntimeNotReady
		}
	}
	return organizationID, userID, nil
}

func (repo Repository) Create(ctx context.Context, tenantContext tenant.Context, input ruleInput) (Rule, error) {
	organizationID, userID, err := repo.beginSave(ctx, tenantContext, input.Enabled)
	if err != nil {
		return Rule{}, err
	}
	if err := aiReleaseProblem(input.TriggerKind, input.Enabled, tenantContext.HasModule(AIModule)); err != nil {
		return Rule{}, err
	}
	operationCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	tx, err := repo.db.Pool().Begin(operationCtx)
	if err != nil {
		return Rule{}, err
	}
	defer rollback(tx)
	if err := prepareSave(operationCtx, tx, organizationID); err != nil {
		return Rule{}, err
	}
	source, err := lockSource(operationCtx, tx, organizationID, input)
	if err != nil {
		return Rule{}, err
	}
	if err := validateActions(operationCtx, tx, organizationID, "", source, &input, tenantContext.HasModule(automationsModule)); err != nil {
		return Rule{}, err
	}
	var ruleID string
	err = tx.QueryRow(operationCtx, `insert into private.stage_movement_rules (
 organization_id, stage_id, trigger_kind, target_stage_id, wait_minutes, lost_reason,
 is_enabled, activated_at, acting_user_id, created_by, updated_by,
 assign_user_id, notify_target, notify_user_id, automation_id, pipeline_id
 ) values ($1::uuid, $2::uuid, $3, $4::uuid, $5, $6, $7,
 case when $7 then clock_timestamp() end, case when $7 then $8::uuid end, $8::uuid, $8::uuid,
 $9::uuid, $10, $11::uuid, $12::uuid, $13::uuid)
 returning id::text`, organizationID, nullableUUID(input.StageID), input.TriggerKind, nullableUUID(input.TargetStageID), input.WaitMinutes, input.LostReason, input.Enabled, userID,
		nullableUUID(input.AssignUserID), nullableText(input.NotifyTarget), nullableUUID(input.NotifyUserID), nullableUUID(input.AutomationID), nullableUUID(input.PipelineID)).Scan(&ruleID)
	if isUniqueViolation(err) {
		return Rule{}, ErrRuleExists
	}
	if err != nil {
		return Rule{}, err
	}
	return commitAndRead(operationCtx, tx, organizationID, ruleID)
}

func (repo Repository) Update(ctx context.Context, tenantContext tenant.Context, ruleID string, input ruleInput) (Rule, error) {
	ruleID, valid := normalizeUUID(ruleID)
	if !valid {
		return Rule{}, ErrNotFound
	}
	organizationID, userID, err := repo.beginSave(ctx, tenantContext, input.Enabled)
	if err != nil {
		return Rule{}, err
	}
	operationCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	tx, err := repo.db.Pool().Begin(operationCtx)
	if err != nil {
		return Rule{}, err
	}
	defer rollback(tx)
	if err := prepareSave(operationCtx, tx, organizationID); err != nil {
		return Rule{}, err
	}
	var currentTarget *string
	var currentWait *int
	var currentEnabled bool
	var currentRevision int64
	err = tx.QueryRow(operationCtx, `select coalesce(stage_id::text, ''), coalesce(pipeline_id::text, ''), trigger_kind, target_stage_id::text, wait_minutes, is_enabled, revision
 from private.stage_movement_rules where organization_id = $1::uuid and id = $2::uuid for update`, organizationID, ruleID).Scan(&input.StageID, &input.PipelineID, &input.TriggerKind, &currentTarget, &currentWait, &currentEnabled, &currentRevision)
	if errors.Is(err, pgx.ErrNoRows) {
		return Rule{}, ErrNotFound
	}
	if err != nil {
		return Rule{}, err
	}
	if currentRevision != input.ExpectedRevision {
		return Rule{}, ErrRuleChanged
	}
	if err := aiReleaseProblem(input.TriggerKind, input.Enabled, tenantContext.HasModule(AIModule)); err != nil {
		return Rule{}, err
	}
	if err := input.applyWait(input.WaitMinutes); err != nil {
		return Rule{}, err
	}
	source, err := lockSource(operationCtx, tx, organizationID, input)
	if err != nil {
		return Rule{}, err
	}
	if err := validateActions(operationCtx, tx, organizationID, ruleID, source, &input, tenantContext.HasModule(automationsModule)); err != nil {
		return Rule{}, err
	}
	// Turning the rule on, or changing where and when it moves, starts a new
	// activation: only what happens from now on counts, under the editor's name.
	previousTarget := ""
	if currentTarget != nil {
		previousTarget = *currentTarget
	}
	activate := input.Enabled && (!currentEnabled || previousTarget != input.TargetStageID || !sameWait(currentWait, input.WaitMinutes))
	command, err := tx.Exec(operationCtx, `update private.stage_movement_rules set
 target_stage_id = $3::uuid, wait_minutes = $4, lost_reason = $5, is_enabled = $6,
 assign_user_id = $10::uuid, notify_target = $11, notify_user_id = $12::uuid, automation_id = $13::uuid,
 activated_at = case when $7 then clock_timestamp() else activated_at end,
 acting_user_id = case when $7 then $8::uuid else acting_user_id end,
 next_scan_at = case when $7 then clock_timestamp() else next_scan_at end,
 revision = revision + 1, updated_by = $8::uuid, updated_at = clock_timestamp()
 where organization_id = $1::uuid and id = $2::uuid and revision = $9`, organizationID, ruleID, nullableUUID(input.TargetStageID), input.WaitMinutes, input.LostReason, input.Enabled, activate, userID, input.ExpectedRevision,
		nullableUUID(input.AssignUserID), nullableText(input.NotifyTarget), nullableUUID(input.NotifyUserID), nullableUUID(input.AutomationID))
	if err != nil {
		return Rule{}, err
	}
	if command.RowsAffected() != 1 {
		return Rule{}, ErrRuleChanged
	}
	return commitAndRead(operationCtx, tx, organizationID, ruleID)
}

// ListActivity returns the latest decisions about the leads of one column
// (whatever rule decided them) or, for a pipeline, the decisions of the rules
// of the pipeline itself.
func (repo Repository) ListActivity(ctx context.Context, tenantContext tenant.Context, scope Scope, limit int) ([]ActivityEntry, error) {
	if !canViewRules(tenantContext) {
		return nil, tenant.ErrOrganizationAccessDenied
	}
	organizationID, validOrganization := normalizeUUID(tenantContext.OrganizationID)
	if !validOrganization {
		return nil, tenant.ErrOrganizationAccessDenied
	}
	if limit < 1 || limit > 50 {
		limit = 20
	}
	filter, scopeID := "log.from_stage_id = $2::uuid", scope.StageID
	if scope.StageID == "" {
		filter, scopeID = `log.rule_id in (select rule.id from private.stage_movement_rules rule
   where rule.organization_id = $1::uuid and rule.stage_id is null and rule.pipeline_id = $2::uuid)`, scope.PipelineID
	}
	rows, err := repo.db.Pool().Query(ctx, `select log.id::text, log.lead_id::text,
 case when $4 then coalesce(lead.name, '') else '' end, log.trigger_kind,
 log.from_stage_id::text, log.to_stage_id::text, coalesce(target.name, ''),
 log.outcome, log.reason, log.details, log.trigger_occurred_at, log.created_at
 from private.stage_movement_log log
 join public.leads lead on lead.id = log.lead_id and lead.organization_id = log.organization_id
 left join public.stages target on target.id = log.to_stage_id and target.organization_id = log.organization_id
 where log.organization_id = $1::uuid and `+filter+`
 order by log.created_at desc, log.id desc limit $3`, organizationID, scopeID, limit, canSeeLeadNames(tenantContext))
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	entries := []ActivityEntry{}
	for rows.Next() {
		var entry ActivityEntry
		var details []byte
		if err := rows.Scan(&entry.ID, &entry.LeadID, &entry.LeadName, &entry.TriggerKind, &entry.FromStageID,
			&entry.ToStageID, &entry.ToStageName, &entry.Outcome, &entry.Reason, &details, &entry.OccurredAt, &entry.CreatedAt); err != nil {
			return nil, err
		}
		if len(details) > 0 {
			// An unreadable record must not hide the rest of the list.
			_ = json.Unmarshal(details, &entry.Details)
		}
		entries = append(entries, entry)
	}
	return entries, rows.Err()
}

func prepareSave(ctx context.Context, tx pgx.Tx, organizationID string) error {
	if _, err := tx.Exec(ctx, `set local lock_timeout = '2s'; set local statement_timeout = '4s'`); err != nil {
		return err
	}
	// One writer per organization: two managers cannot build A→B and B→A together.
	_, err := tx.Exec(ctx, `select pg_advisory_xact_lock(hashtextextended('stage_movement_rules:' || $1::text, 0))`, organizationID)
	return err
}

func commitAndRead(ctx context.Context, tx pgx.Tx, organizationID, ruleID string) (Rule, error) {
	rule, err := scanRule(tx.QueryRow(ctx, ruleSelectSQL+`
 where rule.organization_id = $1::uuid and rule.id = $2::uuid`, organizationID, ruleID))
	if err != nil {
		return Rule{}, err
	}
	if err := tx.Commit(ctx); err != nil {
		return Rule{}, err
	}
	return rule, nil
}

func sameWait(left, right *int) bool {
	if left == nil || right == nil {
		return left == nil && right == nil
	}
	return *left == *right
}

func isUniqueViolation(err error) bool {
	var postgresError *pgconn.PgError
	// One rule per trigger in each column, and one per trigger in each pipeline.
	return errors.As(err, &postgresError) && postgresError.Code == "23505" &&
		(strings.Contains(postgresError.ConstraintName, "stage_movement_rules_unique_trigger") ||
			strings.Contains(postgresError.ConstraintName, "stage_movement_rules_unique_pipeline_trigger"))
}

func rollback(tx pgx.Tx) {
	cleanupCtx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	_ = tx.Rollback(cleanupCtx)
}
