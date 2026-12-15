package leads

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

const stageMovementRuleContract = "stage_movement_rule_v1"

// StageMovementMove asks for one automatic move decided by a stage movement
// rule ("when the agent contacts the lead, move to X"). It runs inside the
// rule worker transaction, so the move and its log entry commit together.
type StageMovementMove struct {
	OrganizationID string
	ActorID        string
	LeadID         string
	FromStageID    string
	ToStageID      string
	RuleID         string
	TriggerKind    string
	LostReason     *string
	// DealStatus is the status the lead must have now: "open" (the default)
	// for a lead in progress, "won" or "lost" for the rules that answer to a
	// closed deal. A closed deal is only put in its place: its result never
	// changes here.
	DealStatus string
}

// StageMovementOutcome reports a business decision, never a retryable
// infrastructure failure (those are returned as errors).
type StageMovementOutcome string

const (
	StageMovementMoved              StageMovementOutcome = "moved"
	StageMovementLeadChanged        StageMovementOutcome = "lead_changed"
	StageMovementActorForbidden     StageMovementOutcome = "actor_forbidden"
	StageMovementTargetUnavailable  StageMovementOutcome = "target_unavailable"
	StageMovementLostReasonRequired StageMovementOutcome = "lost_reason_required"
	StageMovementRefused            StageMovementOutcome = "move_refused"
	StageMovementStatusWouldChange  StageMovementOutcome = "status_would_change"
	StageMovementAssigned           StageMovementOutcome = "assigned"
	StageMovementAssigneeGone       StageMovementOutcome = "assignee_unavailable"
	StageMovementLeadInPool         StageMovementOutcome = "lead_in_pool"
	StageMovementAssignRefused      StageMovementOutcome = "assign_refused"
)

type StageMovementResult struct {
	Outcome     StageMovementOutcome
	afterCommit func()
}

// AfterCommit runs the effects that must not happen if the worker
// transaction rolls back. The caller invokes it only after a successful commit.
func (result StageMovementResult) AfterCommit() {
	if result.afterCommit != nil {
		result.afterCommit()
	}
}

// MoveLeadForStageMovementRule reuses the canonical board move (moveStageTx):
// tenant checks, destination resolution, deal status, activity, audit log and
// every database trigger of a stage change. For a lead in progress, a Lost
// column is accepted when the rule carries the loss reason and a Won column
// never receives leads this way. A lead that is already won or lost is only
// moved when its result stays exactly as it is.
// The caller owns the transaction.
func (repo Repository) MoveLeadForStageMovementRule(ctx context.Context, tx pgx.Tx, resolver transactionalTenantResolver, input StageMovementMove) (StageMovementResult, error) {
	for _, id := range []*string{&input.OrganizationID, &input.ActorID, &input.LeadID, &input.FromStageID, &input.ToStageID, &input.RuleID} {
		normalized, ok := normalizeUUID(*id)
		if !ok {
			return StageMovementResult{}, errors.New("stage movement move: invalid identifier")
		}
		*id = normalized
	}
	input.TriggerKind = strings.TrimSpace(input.TriggerKind)
	if input.DealStatus == "" {
		input.DealStatus = "open"
	}
	closed := input.DealStatus == "won" || input.DealStatus == "lost"
	if resolver == nil || input.FromStageID == input.ToStageID || input.TriggerKind == "" || len(input.TriggerKind) > 60 ||
		(input.DealStatus != "open" && !closed) {
		return StageMovementResult{}, errors.New("stage movement move: invalid request")
	}
	refused := func(outcome StageMovementOutcome) (StageMovementResult, error) {
		return StageMovementResult{Outcome: outcome}, nil
	}
	actor, allowed, err := stageMovementActor(ctx, tx, resolver, input.OrganizationID, input.ActorID)
	if err != nil {
		return StageMovementResult{}, err
	}
	if !allowed {
		return refused(StageMovementActorForbidden)
	}

	current, err := repo.getLeadSnapshotForUpdate(ctx, tx, input.OrganizationID, input.LeadID)
	if errors.Is(err, ErrLeadNotFound) {
		return refused(StageMovementLeadChanged)
	}
	if err != nil {
		return StageMovementResult{}, err
	}
	if current.StageID != input.FromStageID || current.DealStatus != input.DealStatus {
		return refused(StageMovementLeadChanged)
	}

	// The destination is re-checked under this transaction: an archived stage, a
	// stage moved to another pipeline or a Won stage never receives leads.
	destination, err := repo.resolveMoveStageDestination(ctx, tx, input.OrganizationID, input.ToStageID)
	if errors.Is(err, ErrInvalidReference) {
		return refused(StageMovementTargetUnavailable)
	}
	if err != nil {
		return StageMovementResult{}, err
	}
	if destination.PipelineID == nil || destination.StageID == nil || *destination.StageID != input.ToStageID ||
		current.PipelineID != *destination.PipelineID || (destination.IsWon && input.DealStatus != "won") {
		return refused(StageMovementTargetUnavailable)
	}
	// A column may also close the deal through its own "on enter" automation.
	status, err := repo.resolveMoveStageDealStatus(ctx, tx, input.OrganizationID, input.ToStageID, destination.IsWon, destination.IsLost)
	if errors.Is(err, ErrMoveStageConfigurationConflict) {
		return refused(StageMovementTargetUnavailable)
	}
	if err != nil {
		return StageMovementResult{}, err
	}
	var lostReason *string
	if closed {
		// The destination may keep the result (another column, or the column of
		// that same result) but never change or reopen it.
		if status == "" {
			if status, err = repo.resolveStageTransitionDealStatus(ctx, tx, input.OrganizationID, current, ""); err != nil {
				return StageMovementResult{}, err
			}
		}
		if status != "" && status != input.DealStatus {
			return refused(StageMovementStatusWouldChange)
		}
		if input.DealStatus == "lost" && strings.TrimSpace(current.LostReason) != "" {
			reason := strings.TrimSpace(current.LostReason)
			lostReason = &reason
		}
	} else {
		switch status {
		case "won":
			return refused(StageMovementTargetUnavailable)
		case "lost":
			if input.LostReason == nil || strings.TrimSpace(*input.LostReason) == "" {
				return refused(StageMovementLostReasonRequired)
			}
			reason := strings.TrimSpace(*input.LostReason)
			lostReason = &reason
		}
	}

	rawRevision, ok := current.Data["updated_at"].(string)
	if !ok {
		return refused(StageMovementLeadChanged)
	}
	revision, err := time.Parse(time.RFC3339Nano, rawRevision)
	if err != nil {
		return refused(StageMovementLeadChanged)
	}
	request := MoveStageRequest{StageID: input.ToStageID, ExpectedUpdatedAt: &revision, LostReason: lostReason}
	stageInput, err := request.Validate()
	if err != nil {
		return StageMovementResult{}, err
	}
	stageInput.ExpectedStageID = patchString{Set: true, Value: optionalString(current.StageID, 36)}
	provenance := automationStageProvenance{MovementRuleID: input.RuleID, TriggerKind: input.TriggerKind}
	transition, err := repo.moveStageTx(ctx, tx, actor, input.LeadID, stageInput, &provenance)
	switch {
	case errors.Is(err, ErrLeadStageChanged), errors.Is(err, ErrLeadChanged), errors.Is(err, ErrLeadNotFound):
		return refused(StageMovementLeadChanged)
	case errors.Is(err, tenant.ErrOrganizationAccessDenied):
		return refused(StageMovementActorForbidden)
	case errors.Is(err, ErrInvalidReference), errors.Is(err, ErrMoveStageDestinationUnavailable), errors.Is(err, ErrMoveStageConfigurationConflict):
		return refused(StageMovementTargetUnavailable)
	case errors.Is(err, ErrLostReasonRequired):
		return refused(StageMovementLostReasonRequired)
	case errors.Is(err, ErrInvalidInput):
		// A business rule of the board refused this move (for example a column
		// configured in a way the rule did not foresee). Retrying cannot fix it.
		return refused(StageMovementRefused)
	case err != nil:
		return StageMovementResult{}, err
	}
	if !transition.Result.StageChanged {
		return refused(StageMovementLeadChanged)
	}
	if closed && transition.StatusInput.DealStatus.Set && transition.StatusInput.DealStatus.Value != nil &&
		*transition.StatusInput.DealStatus.Value != input.DealStatus {
		// The caller discards everything written so far: this move would have
		// changed the result of the deal.
		return refused(StageMovementStatusWouldChange)
	}
	// Open boards refresh from this event, the same one a manual move emits.
	if err := appendLeadRealtimeEvent(ctx, tx, actor, "lead.stage_moved", map[string]any{
		"leadId":     transition.Result.Lead.ID,
		"pipelineId": transition.Result.Lead.PipelineID,
		"stageId":    transition.Result.Lead.StageID,
		"origin":     "stage_movement_rule",
		"ruleId":     input.RuleID,
	}); err != nil {
		return StageMovementResult{}, err
	}
	return StageMovementResult{Outcome: StageMovementMoved, afterCommit: func() {
		repo.dispatchDealStatusSideEffects(actor, transition.Before, transition.StatusInput)
	}}, nil
}

// StageMovementAssign asks for a lead to be handed to a person by a stage
// movement rule.
type StageMovementAssign struct {
	OrganizationID string
	ActorID        string
	LeadID         string
	UserID         string
	RuleID         string
	TriggerKind    string
}

// AssignLeadForStageMovementRule hands the lead over through the same path as
// the "transfer" of the card (team of the new person, managed queues,
// assignment log and the notice to who receives it), as the manager who
// turned the rule on. A lead that already is with that person counts as done.
// The caller owns the transaction.
func (repo Repository) AssignLeadForStageMovementRule(ctx context.Context, tx pgx.Tx, resolver transactionalTenantResolver, input StageMovementAssign) (StageMovementOutcome, string, error) {
	for _, id := range []*string{&input.OrganizationID, &input.ActorID, &input.LeadID, &input.UserID, &input.RuleID} {
		normalized, ok := normalizeUUID(*id)
		if !ok {
			return "", "", errors.New("stage movement assign: invalid identifier")
		}
		*id = normalized
	}
	if resolver == nil {
		return "", "", errors.New("stage movement assign: invalid request")
	}
	actor, allowed, err := stageMovementActor(ctx, tx, resolver, input.OrganizationID, input.ActorID)
	if err != nil {
		return "", "", err
	}
	if !allowed {
		return StageMovementActorForbidden, "", nil
	}
	current, err := repo.getLeadSnapshotForUpdate(ctx, tx, input.OrganizationID, input.LeadID)
	if errors.Is(err, ErrLeadNotFound) {
		return StageMovementLeadChanged, "", nil
	}
	if err != nil {
		return "", "", err
	}
	if isQueuePoolSnapshot(current) {
		return StageMovementLeadInPool, "", nil
	}
	if !canOperateLeadSnapshot(actor, current) {
		return StageMovementActorForbidden, "", nil
	}
	var userName string
	err = tx.QueryRow(ctx, `select coalesce(account.name, '')
		from public.organization_members member
		join public.users account on account.id = member.user_id and account.is_active
		where member.organization_id = $1::uuid and member.user_id = $2::uuid
		  and member.is_active and member.deleted_at is null`, input.OrganizationID, input.UserID).Scan(&userName)
	if errors.Is(err, pgx.ErrNoRows) {
		return StageMovementAssigneeGone, "", nil
	}
	if err != nil {
		return "", "", err
	}
	if current.AssignedUserID == input.UserID {
		return StageMovementAssigned, userName, nil
	}
	teamID, err := repo.resolveManualAssignmentTeam(ctx, tx, actor, current, &input.UserID)
	switch {
	case errors.Is(err, ErrInvalidReference):
		return StageMovementAssigneeGone, "", nil
	case errors.Is(err, errLeadAssigneeBusy):
		return StageMovementAssignRefused, "", nil
	case errors.Is(err, tenant.ErrOrganizationAccessDenied):
		return StageMovementActorForbidden, "", nil
	case errors.Is(err, ErrInvalidInput):
		return StageMovementAssignRefused, "", nil
	case err != nil:
		return "", "", err
	}
	err = repo.transferLeadAssignee(ctx, tx, actor, current, &input.UserID, teamID, stageMovementAssignReason)
	switch {
	case errors.Is(err, ErrQueuePoolConflict), errors.Is(err, ErrQueueManagedReleaseRequired):
		return StageMovementLeadInPool, "", nil
	case errors.Is(err, tenant.ErrOrganizationAccessDenied):
		return StageMovementActorForbidden, "", nil
	case errors.Is(err, ErrInvalidReference), errors.Is(err, ErrInvalidInput):
		return StageMovementAssignRefused, "", nil
	case err != nil:
		return "", "", err
	}
	// Open boards refresh from this event, the same one a manual transfer emits.
	if err := appendLeadRealtimeEvent(ctx, tx, actor, "lead.assigned", map[string]any{
		"leadId":         current.ID,
		"assignedUserId": input.UserID,
		"origin":         "stage_movement_rule",
		"ruleId":         input.RuleID,
	}); err != nil {
		return "", "", err
	}
	return StageMovementAssigned, userName, nil
}

// stageMovementAssignReason is written to the assignment log so the history of
// the lead says a rule of the column handed it over, not a person.
const stageMovementAssignReason = "stage_movement_rule"

// stageMovementActor resolves the manager a rule runs as and says whether the
// rule may still act in that name: an active member of the account, with the
// permission to operate leads and a valid plan. No module is required:
// movement rules belong to every organization.
func stageMovementActor(ctx context.Context, tx pgx.Tx, resolver transactionalTenantResolver, organizationID, actorID string) (tenant.Context, bool, error) {
	if err := lockActiveOrganizationMember(ctx, tx, organizationID, actorID); err != nil {
		var classified *automationCommandError
		if errors.As(err, &classified) {
			return tenant.Context{}, false, nil
		}
		return tenant.Context{}, false, err
	}
	actor, err := resolver.ResolveInTx(ctx, tx, actorID, organizationID)
	if errors.Is(err, tenant.ErrOrganizationAccessDenied) {
		return tenant.Context{}, false, nil
	}
	if err != nil {
		return tenant.Context{}, false, err
	}
	allowed := actor.OrganizationID == organizationID && actor.UserID == actorID &&
		actor.HasPermission(permissions.LeadOperate) && actor.HasBillingAccessAt(time.Now())
	return actor, allowed, nil
}

// StageMovementActorAllowed is the same check for the rules that neither move
// nor hand over the lead (they only warn or start an automation).
func (repo Repository) StageMovementActorAllowed(ctx context.Context, tx pgx.Tx, resolver transactionalTenantResolver, organizationID, actorID string) (bool, error) {
	organizationID, validOrganization := normalizeUUID(organizationID)
	actorID, validActor := normalizeUUID(actorID)
	if resolver == nil || !validOrganization || !validActor {
		return false, errors.New("stage movement actor: invalid request")
	}
	_, allowed, err := stageMovementActor(ctx, tx, resolver, organizationID, actorID)
	return allowed, err
}
