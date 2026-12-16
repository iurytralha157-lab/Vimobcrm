package stagemovement

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

const (
	timedRuleBatch   = 20
	silentLeadBatch  = 200
	signalBatch      = 40
	signalRounds     = 3
	movedOutcome     = "moved"
	skippedOutcome   = "skipped"
	assignedOutcome  = "assigned"
	startedOutcome   = "started"
	reasonRateLimit  = "rate_limited"
	reasonNoActor    = "actor_forbidden"
	reasonMoverError = "move_refused"
	// Reasons of the actions added to the rules.
	reasonAssignUnavailable     = "assign_unavailable"
	reasonAssignRefused         = "assign_refused"
	reasonNoAction              = "no_action"
	problemNoAssignee           = "notify_no_assignee"
	problemRecipientUnavailable = "notify_recipient_unavailable"
	problemNoticeFailed         = "notify_failed"
	problemAutomationOff        = "automation_unavailable"
	problemAutomationFailed     = "automation_failed"
)

// Mover performs the canonical lead move inside the worker transaction. It is
// injected by the app so this package does not depend on the leads package.
type Mover func(ctx context.Context, tx pgx.Tx, request MoveRequest) (MoveResult, error)

type MoveRequest struct {
	OrganizationID, ActorID, LeadID, FromStageID, ToStageID, RuleID, TriggerKind string
	LostReason                                                                   *string
	// DealStatus is the status the lead has now ("open", "won" or "lost"). A
	// move asked by a won or lost rule must leave it as it is.
	DealStatus string
}

// Assigner hands the lead to a person, as the user the rule runs as.
type Assigner func(ctx context.Context, tx pgx.Tx, request AssignRequest) (AssignResult, error)

type AssignRequest struct {
	OrganizationID, ActorID, LeadID, UserID, RuleID, TriggerKind string
}

// AssignResult carries "assigned" (also when the lead already was with that
// person) or the business reason not to hand it over.
type AssignResult struct {
	Outcome  string
	UserName string
}

// AutomationStarter queues one automation for the lead inside the worker
// transaction.
type AutomationStarter func(ctx context.Context, tx pgx.Tx, request AutomationRequest) (AutomationResult, error)

type AutomationRequest struct {
	OrganizationID, AutomationID, LeadID string
}

// AutomationResult carries "started" or the business reason not to start.
type AutomationResult struct {
	Outcome        string
	ExecutionID    string
	AutomationName string
	AfterCommit    func()
}

// ActorCheck says whether the rule may still act in the name of the manager
// who turned it on. Moving and handing over check it themselves; this is for
// the rules that only warn or start an automation.
type ActorCheck func(ctx context.Context, tx pgx.Tx, organizationID, actorID string) (bool, error)

func (repo Repository) WithActorCheck(check ActorCheck) Repository {
	repo.actorCheck = check
	return repo
}

// WithAssigner enables the "hand the lead to a person" action.
func (repo Repository) WithAssigner(assigner Assigner) Repository {
	repo.assigner = assigner
	return repo
}

// WithAutomationStarter enables the "start an automation" action.
func (repo Repository) WithAutomationStarter(starter AutomationStarter) Repository {
	repo.starter = starter
	return repo
}

// MoveResult carries "moved" or the business reason not to move. AfterCommit,
// when set, runs only after the worker transaction commits.
type MoveResult struct {
	Outcome     string
	AfterCommit func()
}

// WithMover enables the rules. Without it they can be saved disabled but not
// turned on, and pending signals wait instead of guessing.
func (repo Repository) WithMover(mover Mover) Repository {
	repo.mover = mover
	return repo
}

type WorkerConfig struct {
	Enabled  bool
	Interval time.Duration
}

type CycleResult struct {
	Enqueued, Moved, Skipped, Dropped, Failed int
}

func (result *CycleResult) add(other CycleResult) {
	result.Enqueued += other.Enqueued
	result.Moved += other.Moved
	result.Skipped += other.Skipped
	result.Dropped += other.Dropped
	result.Failed += other.Failed
}

// StartWorker runs the cycles until ctx ends. The returned channel closes
// after the cycle in progress finishes, so shutdown can wait for it.
func (repo Repository) StartWorker(ctx context.Context, logger *slog.Logger, config WorkerConfig) <-chan struct{} {
	done := make(chan struct{})
	if !config.Enabled || repo.mover == nil {
		close(done)
		return done
	}
	if config.Interval < 5*time.Second {
		config.Interval = 5 * time.Second
	}
	if logger == nil {
		logger = slog.Default()
	}
	go func() {
		defer close(done)
		timer := time.NewTimer(15 * time.Second)
		defer timer.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-timer.C:
				result, err := repo.ProcessOnce(ctx)
				if err != nil && ctx.Err() == nil {
					// Deliberately no error text or lead/user identifiers: only the
					// database error class, enough to tell a lock wait from a bug.
					logger.Error("stage movement cycle failed", "code", "cycle_error", "sqlstate", sqlState(err), "enqueued", result.Enqueued, "moved", result.Moved, "skipped", result.Skipped, "failed", result.Failed)
				} else if result.Moved+result.Skipped+result.Failed > 0 {
					logger.Info("stage movement cycle", "enqueued", result.Enqueued, "moved", result.Moved, "skipped", result.Skipped, "dropped", result.Dropped, "failed", result.Failed)
				}
				timer.Reset(config.Interval)
			}
		}
	}()
	return done
}

// ProcessOnce runs one bounded cycle: find leads that became silent, then
// evaluate the pending signals. It only reads and writes the database.
func (repo Repository) ProcessOnce(ctx context.Context) (result CycleResult, returnErr error) {
	defer func() {
		if recover() != nil {
			returnErr = errors.New("stage movement cycle panic")
		}
	}()
	if repo.mover == nil {
		return result, nil
	}
	cycleCtx, cancel := context.WithTimeout(ctx, 40*time.Second)
	defer cancel()
	// Before the migration is applied there is nothing to do, and no error.
	ready, err := repo.tablesReady(cycleCtx)
	if err != nil || !ready {
		return result, err
	}
	var now time.Time
	if err := repo.db.Pool().QueryRow(cycleCtx, `select clock_timestamp()`).Scan(&now); err != nil {
		return result, err
	}
	// Evaluated signals are kept for an hour so the same event is never
	// enqueued twice; older ones go away here.
	if _, err := repo.db.Pool().Exec(cycleCtx, purgeSignalsSQL, now); err != nil {
		return result, err
	}
	rules, err := loadDueTimedRules(cycleCtx, repo, now)
	if err != nil {
		return result, err
	}
	for _, rule := range rules {
		if !budgetAvailable(cycleCtx) {
			break
		}
		enqueued, err := repo.scanTimedRule(cycleCtx, rule, now)
		result.Enqueued += enqueued
		if err != nil && returnErr == nil {
			returnErr = err
		}
	}
	for round := 0; round < signalRounds && budgetAvailable(cycleCtx); round++ {
		// Moves committed so far may have left something for the next column.
		command, err := repo.db.Pool().Exec(cycleCtx, reconcileRecentMovesSQL, now)
		if err != nil {
			return result, err
		}
		result.Enqueued += int(command.RowsAffected())
		if command, err = repo.db.Pool().Exec(cycleCtx, reconcileDealChainSQL, now); err != nil {
			return result, err
		}
		result.Enqueued += int(command.RowsAffected())
		// Read the clock only now: the signals written just above, by the scan
		// and by the previous round are due from the moment they were written.
		if err := repo.db.Pool().QueryRow(cycleCtx, `select clock_timestamp()`).Scan(&now); err != nil {
			return result, err
		}
		signals, err := loadDueSignals(cycleCtx, repo, now)
		if err != nil {
			return result, err
		}
		progressed := false
		for _, signal := range signals {
			if !budgetAvailable(cycleCtx) {
				break
			}
			committed, handled, err := repo.processSignal(cycleCtx, signal, now)
			result.add(committed)
			progressed = progressed || handled
			if err != nil && returnErr == nil {
				returnErr = err
			}
		}
		// A round that handled nothing (busy leads, or nothing due) would only
		// repeat itself; the next cycle starts again in a few seconds.
		if !progressed {
			break
		}
	}
	return result, returnErr
}

func budgetAvailable(ctx context.Context) bool {
	deadline, ok := ctx.Deadline()
	return ctx.Err() == nil && (!ok || time.Until(deadline) >= 10*time.Second)
}

type timedRule struct {
	ID             string
	OrganizationID string
}

type pendingSignal struct {
	ID             int64
	OrganizationID string
	LeadID         string
}

// Both loaders read identities without locks; each one is read again and
// locked in its own short transaction.
func loadDueTimedRules(ctx context.Context, repo Repository, now time.Time) ([]timedRule, error) {
	rows, err := repo.db.Pool().Query(ctx, dueTimedRulesSQL, now, timedRuleBatch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	rules := []timedRule{}
	for rows.Next() {
		var rule timedRule
		if err := rows.Scan(&rule.ID, &rule.OrganizationID); err != nil {
			return nil, err
		}
		rules = append(rules, rule)
	}
	return rules, rows.Err()
}

func loadDueSignals(ctx context.Context, repo Repository, now time.Time) ([]pendingSignal, error) {
	rows, err := repo.db.Pool().Query(ctx, dueSignalsSQL, now, signalBatch)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	signals := []pendingSignal{}
	for rows.Next() {
		var signal pendingSignal
		if err := rows.Scan(&signal.ID, &signal.OrganizationID, &signal.LeadID); err != nil {
			return nil, err
		}
		signals = append(signals, signal)
	}
	return signals, rows.Err()
}

// sqlState names the class of a database error (lock timeout, constraint...)
// without carrying its text.
func sqlState(err error) string {
	var postgresError *pgconn.PgError
	if errors.As(err, &postgresError) {
		return postgresError.Code
	}
	return ""
}

func (repo Repository) scanTimedRule(ctx context.Context, rule timedRule, now time.Time) (enqueued int, returnErr error) {
	defer func() {
		if recover() != nil {
			enqueued, returnErr = 0, errors.New("stage movement scan panic")
		}
	}()
	phaseCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	tx, err := repo.db.Pool().Begin(phaseCtx)
	if err != nil {
		return 0, err
	}
	defer rollback(tx)
	if _, err := tx.Exec(phaseCtx, `set local lock_timeout = '2s'; set local statement_timeout = '6s'`); err != nil {
		return 0, err
	}
	var stageID, pipelineID, targetStageID *string
	var waitMinutes *int
	var activatedAt *time.Time
	err = tx.QueryRow(phaseCtx, claimTimedRuleSQL, rule.OrganizationID, rule.ID, now).Scan(&stageID, &pipelineID, &targetStageID, &waitMinutes, &activatedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return 0, nil
	}
	if err != nil {
		return 0, err
	}
	if waitMinutes == nil || activatedAt == nil || (stageID == nil && pipelineID == nil) {
		return 0, tx.Commit(phaseCtx)
	}
	// What is left of this rule's hour decides how many leads enter the queue.
	var used int
	if err := tx.QueryRow(phaseCtx, silentRuleHourUsageSQL, rule.ID, now, rule.OrganizationID).Scan(&used); err != nil {
		return 0, err
	}
	batch := silentScanBatch(used)
	if batch == 0 {
		return 0, tx.Commit(phaseCtx)
	}
	query, scope := enqueueSilentLeadsSQL, stageID
	if stageID == nil {
		query, scope = enqueueSilentPipelineLeadsSQL, pipelineID
	}
	command, err := tx.Exec(phaseCtx, query, rule.OrganizationID, rule.ID, now, *scope, *activatedAt, *waitMinutes, batch)
	if err != nil {
		return 0, err
	}
	if err := tx.Commit(phaseCtx); err != nil {
		return 0, err
	}
	return int(command.RowsAffected()), nil
}

// silentScanBatch says how many leads one scan may put in the queue, given
// what the rule already used of its hour.
func silentScanBatch(usedThisHour int) int {
	left := maximumSilentMovesPerRuleHour - usedThisHour
	if left <= 0 {
		return 0
	}
	if left > silentLeadBatch {
		return silentLeadBatch
	}
	return left
}

type leadState struct {
	StageID    *string
	PipelineID *string
	DealStatus string
	EnteredAt  time.Time
	Suppressed bool
}

type activeRule struct {
	ID            string
	TargetStageID *string
	WaitMinutes   *int
	LostReason    *string
	ActivatedAt   time.Time
	ActingUserID  *string
	AssignUserID  *string
	NotifyTarget  *string
	NotifyUserID  *string
	AutomationID  *string
	// PipelineScope marks a rule of the whole pipeline (no column of its own).
	PipelineScope bool
}

// processSignal evaluates one signal in one transaction. handled reports that
// the signal was marked as evaluated or rescheduled (false: the lead or the
// signal was busy and nothing changed).
func (repo Repository) processSignal(ctx context.Context, item pendingSignal, now time.Time) (result CycleResult, handled bool, returnErr error) {
	defer func() {
		if recover() != nil {
			result, handled, returnErr = CycleResult{}, false, errors.New("stage movement signal panic")
		}
	}()
	phaseCtx, cancel := context.WithTimeout(ctx, 10*time.Second)
	defer cancel()
	tx, err := repo.db.Pool().Begin(phaseCtx)
	if err != nil {
		return result, false, err
	}
	defer rollback(tx)
	if _, err := tx.Exec(phaseCtx, `set local lock_timeout = '2s'; set local statement_timeout = '8s'`); err != nil {
		return result, false, err
	}
	var lead leadState
	err = tx.QueryRow(phaseCtx, lockSignalLeadSQL, item.OrganizationID, item.LeadID).Scan(&lead.StageID, &lead.DealStatus, &lead.EnteredAt, &lead.Suppressed, &lead.PipelineID)
	if errors.Is(err, pgx.ErrNoRows) {
		// Busy or being deleted: a deletion also removes the signal.
		return result, false, nil
	}
	if err != nil {
		return result, false, err
	}
	var signal signalFacts
	var attempts int
	err = tx.QueryRow(phaseCtx, claimSignalSQL, item.ID, item.OrganizationID, item.LeadID).Scan(&signal.Kind, &signal.OccurredAt, &signal.RecordedAt, &signal.SourceType, &signal.SourceID, &attempts)
	if errors.Is(err, pgx.ErrNoRows) {
		return result, false, nil
	}
	if err != nil {
		return result, false, err
	}

	savepoint, err := tx.Begin(phaseCtx)
	if err != nil {
		return result, false, err
	}
	outcome, afterCommit, evaluateErr := repo.evaluateSignal(phaseCtx, savepoint, item, lead, signal)
	if evaluateErr != nil {
		rollback(savepoint)
		if attempts+1 >= maximumSignalAttempts {
			// Five infrastructure failures: give up on this event instead of
			// retrying forever. Nothing was moved.
			if _, err := tx.Exec(phaseCtx, finishSignalSQL, item.ID); err != nil {
				return result, false, err
			}
		} else if _, err := tx.Exec(phaseCtx, retrySignalSQL, item.ID, signalRetryAt(attempts+1, now)); err != nil {
			return result, false, err
		}
		if err := tx.Commit(phaseCtx); err != nil {
			return result, false, err
		}
		return CycleResult{Failed: 1}, true, evaluateErr
	}
	if err := savepoint.Commit(phaseCtx); err != nil {
		return result, false, err
	}
	if _, err := tx.Exec(phaseCtx, finishSignalSQL, item.ID); err != nil {
		return result, false, err
	}
	if err := tx.Commit(phaseCtx); err != nil {
		return result, false, err
	}
	if afterCommit != nil {
		afterCommit()
	}
	switch outcome {
	case movedOutcome:
		result.Moved = 1
	case skippedOutcome:
		result.Skipped = 1
	default:
		result.Dropped = 1
	}
	return result, true, nil
}

// evaluateSignal returns "moved", "skipped" (a refusal that was logged) or ""
// (the signal does not apply and leaves no trace).
func (repo Repository) evaluateSignal(ctx context.Context, tx pgx.Tx, item pendingSignal, lead leadState, signal signalFacts) (string, func(), error) {
	// Most triggers are about a lead in progress; won and lost are about a
	// lead that already has that result.
	wantStatus, closedLead := dealTrigger(signal.Kind)
	if !closedLead {
		wantStatus = "open"
	}
	if lead.StageID == nil || lead.DealStatus != wantStatus || lead.Suppressed {
		return "", nil, nil
	}
	fromStageID := *lead.StageID
	var rule activeRule
	var activatedAt *time.Time
	err := tx.QueryRow(ctx, currentRuleSQL, item.OrganizationID, fromStageID, signal.Kind).Scan(&rule.ID, &rule.TargetStageID, &rule.WaitMinutes, &rule.LostReason, &activatedAt, &rule.ActingUserID,
		&rule.AssignUserID, &rule.NotifyTarget, &rule.NotifyUserID, &rule.AutomationID, &rule.PipelineScope)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil, nil
	}
	if err != nil {
		return "", nil, err
	}
	if activatedAt == nil {
		return "", nil, nil
	}
	rule.ActivatedAt = *activatedAt
	if rule.PipelineScope && rule.TargetStageID != nil && *rule.TargetStageID == fromStageID {
		// The lead already is where the rule of the pipeline would put it. The
		// silence rule has nothing to say about that column; for the others the
		// move is dropped and the rest of the rule (hand over, warn, automation)
		// still applies.
		if signal.Kind == TriggerLeadSilent {
			return "", nil, nil
		}
		rule.TargetStageID = nil
		if rule.AssignUserID == nil && rule.NotifyTarget == nil && rule.AutomationID == nil {
			return "", nil, nil
		}
	}

	if closedLead {
		if signal.RecordedAt.Before(rule.ActivatedAt) {
			return "", nil, nil
		}
		var latest string
		err := tx.QueryRow(ctx, latestStatusChangeSQL, item.OrganizationID, item.LeadID).Scan(&latest)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && latest != signal.SourceID) {
			return "", nil, nil
		}
		if err != nil {
			return "", nil, err
		}
	} else if rule.PipelineScope {
		if !pipelineSignalCounts(signal, rule.ActivatedAt) {
			return "", nil, nil
		}
	} else {
		var chain *chainOrigin
		var origin chainOrigin
		err = tx.QueryRow(ctx, chainOriginSQL, item.OrganizationID, item.LeadID, fromStageID, lead.EnteredAt).Scan(&origin.OccurredAt, &origin.RecordedAt, &origin.SourceType, &origin.SourceID)
		if err == nil {
			chain = &origin
		} else if !errors.Is(err, pgx.ErrNoRows) {
			return "", nil, err
		}
		if !signalCounts(signal, rule.ActivatedAt, lead.EnteredAt, chain) {
			return "", nil, nil
		}
	}
	if signal.Kind == TriggerLeadSilent {
		if rule.WaitMinutes == nil {
			return "", nil, nil
		}
		var silent bool
		if err := tx.QueryRow(ctx, stillSilentSQL, item.OrganizationID, item.LeadID, lead.EnteredAt, rule.ActivatedAt, *rule.WaitMinutes).Scan(&silent); err != nil {
			return "", nil, err
		}
		if !silent {
			return "", nil, nil
		}
	}
	var alreadyApplied bool
	if closedLead {
		err = tx.QueryRow(ctx, alreadyAppliedToEventSQL, rule.ID, item.LeadID, lead.EnteredAt, signal.SourceID).Scan(&alreadyApplied)
	} else {
		err = tx.QueryRow(ctx, alreadyMovedSQL, rule.ID, item.LeadID, lead.EnteredAt).Scan(&alreadyApplied)
	}
	if err != nil {
		return "", nil, err
	}
	if alreadyApplied {
		return "", nil, nil
	}

	logDecision := func(outcome string, reason *string, toStageID *string, resultEnteredAt *time.Time, details ActivityDetails) error {
		encoded, err := json.Marshal(details)
		if err != nil {
			return err
		}
		_, err = tx.Exec(ctx, insertLogSQL, item.OrganizationID, rule.ID, item.LeadID, signal.Kind, fromStageID, toStageID,
			lead.EnteredAt, signal.OccurredAt, signal.RecordedAt, signal.SourceType, signal.SourceID, outcome, reason, resultEnteredAt, rule.ActingUserID, string(encoded))
		return err
	}
	skip := func(reason string) (string, func(), error) {
		var alreadyLogged bool
		if err := tx.QueryRow(ctx, recentSameRefusalSQL, rule.ID, item.LeadID, lead.EnteredAt, reason).Scan(&alreadyLogged); err != nil {
			return "", nil, err
		}
		if alreadyLogged {
			return "", nil, nil
		}
		if err := logDecision(skippedOutcome, &reason, rule.TargetStageID, nil, ActivityDetails{}); err != nil {
			return "", nil, err
		}
		return skippedOutcome, nil, nil
	}

	var recentMoves int
	if err := tx.QueryRow(ctx, recentMovesSQL, item.OrganizationID, item.LeadID).Scan(&recentMoves); err != nil {
		return "", nil, err
	}
	if recentMoves >= maximumMovesPerLeadHour {
		return skip(reasonRateLimit)
	}
	if rule.ActingUserID == nil {
		return skip(reasonNoActor)
	}
	if rule.TargetStageID == nil && rule.AssignUserID == nil && repo.actorCheck != nil {
		allowed, err := repo.actorCheck(ctx, tx, item.OrganizationID, *rule.ActingUserID)
		if err != nil {
			return "", nil, err
		}
		if !allowed {
			return skip(reasonNoActor)
		}
	}

	// Moving and handing over go together: if the lead cannot be handed to the
	// chosen person, it is not moved either.
	details := ActivityDetails{}
	afterCommit := []func(){}
	var movedTo *string
	core, err := tx.Begin(ctx)
	if err != nil {
		return "", nil, err
	}
	refuse := func(reason string) (string, func(), error) {
		if err := core.Rollback(ctx); err != nil {
			return "", nil, err
		}
		return skip(reason)
	}
	if rule.TargetStageID != nil {
		moved, err := repo.mover(ctx, core, MoveRequest{
			OrganizationID: item.OrganizationID, ActorID: *rule.ActingUserID, LeadID: item.LeadID,
			FromStageID: fromStageID, ToStageID: *rule.TargetStageID, RuleID: rule.ID,
			TriggerKind: signal.Kind, LostReason: rule.LostReason, DealStatus: wantStatus,
		})
		if err != nil {
			return "", nil, err
		}
		if moved.Outcome != movedOutcome {
			// A business refusal is final for this event: retrying cannot bring
			// back a removed manager, an archived column or a lead that moved on.
			if moved.Outcome == "" {
				return refuse(reasonMoverError)
			}
			return refuse(moved.Outcome)
		}
		movedTo = rule.TargetStageID
		if moved.AfterCommit != nil {
			afterCommit = append(afterCommit, moved.AfterCommit)
		}
	}
	if rule.AssignUserID != nil {
		if repo.assigner == nil {
			return refuse(reasonAssignUnavailable)
		}
		assigned, err := repo.assigner(ctx, core, AssignRequest{
			OrganizationID: item.OrganizationID, ActorID: *rule.ActingUserID, LeadID: item.LeadID,
			UserID: *rule.AssignUserID, RuleID: rule.ID, TriggerKind: signal.Kind,
		})
		if err != nil {
			return "", nil, err
		}
		if assigned.Outcome != assignedOutcome {
			if assigned.Outcome == "" {
				return refuse(reasonAssignRefused)
			}
			return refuse(assigned.Outcome)
		}
		details.AssignedUserID, details.AssignedUserName = *rule.AssignUserID, assigned.UserName
	}
	if err := core.Commit(ctx); err != nil {
		return "", nil, err
	}

	// Warning and automation complement the rule: when one of them cannot
	// happen, the record says so and the rest stands.
	if rule.NotifyTarget != nil {
		names, problem, err := repo.warn(ctx, tx, item, rule, signal, movedTo != nil, details.AssignedUserName)
		if err != nil {
			return "", nil, err
		}
		details.NotifiedNames = names
		if problem != "" {
			details.Problems = append(details.Problems, problem)
		}
	}
	if rule.AutomationID != nil {
		started, problem, err := repo.startAutomation(ctx, tx, item, *rule.AutomationID)
		if err != nil {
			return "", nil, err
		}
		details.AutomationID, details.AutomationName, details.ExecutionID = *rule.AutomationID, started.AutomationName, started.ExecutionID
		if problem != "" {
			details.Problems = append(details.Problems, problem)
		} else if started.AfterCommit != nil {
			afterCommit = append(afterCommit, started.AfterCommit)
		}
	}
	if movedTo == nil && details.AssignedUserID == "" && len(details.NotifiedNames) == 0 && details.ExecutionID == "" {
		// Nothing the rule asks for could be done.
		if len(details.Problems) > 0 {
			return skip(details.Problems[0])
		}
		return skip(reasonNoAction)
	}
	var resultEnteredAt time.Time
	if err := tx.QueryRow(ctx, leadStageEnteredSQL, item.OrganizationID, item.LeadID).Scan(&resultEnteredAt); err != nil {
		return "", nil, err
	}
	if err := logDecision(movedOutcome, nil, movedTo, &resultEnteredAt, details); err != nil {
		return "", nil, err
	}
	return movedOutcome, func() {
		for _, run := range afterCommit {
			run()
		}
	}, nil
}

// warn writes the in-app warning of a rule. A missing recipient is reported
// as a problem of this action, never as an error of the rule.
func (repo Repository) warn(ctx context.Context, tx pgx.Tx, item pendingSignal, rule activeRule, signal signalFacts, moved bool, assignedTo string) ([]string, string, error) {
	var leadName, stageName string
	var assigneeID *string
	if err := tx.QueryRow(ctx, noticeFactsSQL, item.OrganizationID, item.LeadID).Scan(&leadName, &stageName, &assigneeID); err != nil {
		return nil, "", err
	}
	recipient := rule.NotifyUserID
	if *rule.NotifyTarget == NotifyAssignee {
		recipient = assigneeID
		if recipient == nil {
			return nil, problemNoAssignee, nil
		}
	}
	if recipient == nil {
		return nil, problemRecipientUnavailable, nil
	}
	var recipientName string
	err := tx.QueryRow(ctx, noticeRecipientSQL, item.OrganizationID, *recipient).Scan(&recipientName)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, problemRecipientUnavailable, nil
	}
	if err != nil {
		return nil, "", err
	}
	title, content := noticeText(signal.Kind, leadName, stageName, moved, assignedTo)
	metadata, err := json.Marshal(map[string]any{
		"event_key":    "stage_movement_rule",
		"dedupe_key":   "stage_movement:" + rule.ID + ":" + item.LeadID + ":" + signal.SourceType + ":" + signal.SourceID,
		"rule_id":      rule.ID,
		"trigger_kind": signal.Kind,
		// The warning reaches the person in the notification center and by push.
		"dispatch": map[string]any{
			"push": map[string]any{"required": true, "status": "pending"},
		},
	})
	if err != nil {
		return nil, "", err
	}
	// The notification table has its own guards; a refusal there must not
	// undo what the rule already did.
	attempt, err := tx.Begin(ctx)
	if err != nil {
		return nil, "", err
	}
	if _, err := attempt.Exec(ctx, insertNoticeSQL, item.OrganizationID, *recipient, title, content, item.LeadID, string(metadata)); err != nil {
		if rollbackErr := attempt.Rollback(ctx); rollbackErr != nil {
			return nil, "", rollbackErr
		}
		return nil, problemNoticeFailed, nil
	}
	if err := attempt.Commit(ctx); err != nil {
		return nil, "", err
	}
	return []string{recipientName}, "", nil
}

// noticeText says what happened in the words of the screen.
func noticeText(kind, leadName, stageName string, moved bool, assignedTo string) (string, string) {
	titles := map[string]string{
		TriggerAgentContact:         "Corretor fez contato",
		TriggerLeadMessage:          "Lead respondeu",
		TriggerAppointmentScheduled: "Visita ou reunião agendada",
		TriggerAppointmentCompleted: "Visita ou reunião realizada",
		TriggerAppointmentNoShow:    "Cliente não compareceu",
		TriggerAppointmentCancelled: "Visita ou reunião cancelada",
		TriggerLeadSilent:           "Lead sem responder",
		TriggerDealWon:              "Lead ganho",
		TriggerDealLost:             "Lead perdido",
	}
	title := titles[kind]
	if title == "" {
		title = "Regra da coluna"
	}
	if leadName == "" {
		leadName = "Lead"
	}
	content := leadName
	if stageName != "" {
		if moved {
			content += " foi movido para " + stageName
		} else {
			content += " está em " + stageName
		}
	}
	if assignedTo != "" {
		content += " e passou para " + assignedTo
	}
	return title, content + "."
}

// startAutomation queues the automation of a rule. An automation that is off,
// or a lead that already has one running, is a problem of this action only.
func (repo Repository) startAutomation(ctx context.Context, tx pgx.Tx, item pendingSignal, automationID string) (AutomationResult, string, error) {
	if repo.starter == nil {
		return AutomationResult{}, problemAutomationOff, nil
	}
	attempt, err := tx.Begin(ctx)
	if err != nil {
		return AutomationResult{}, "", err
	}
	started, err := repo.starter(ctx, attempt, AutomationRequest{OrganizationID: item.OrganizationID, AutomationID: automationID, LeadID: item.LeadID})
	if err != nil || started.Outcome != startedOutcome {
		if rollbackErr := attempt.Rollback(ctx); rollbackErr != nil {
			return AutomationResult{}, "", rollbackErr
		}
		if err != nil || started.Outcome == "" {
			return AutomationResult{AutomationName: started.AutomationName}, problemAutomationFailed, nil
		}
		return AutomationResult{AutomationName: started.AutomationName}, started.Outcome, nil
	}
	if err := attempt.Commit(ctx); err != nil {
		return AutomationResult{}, "", err
	}
	return started, "", nil
}
