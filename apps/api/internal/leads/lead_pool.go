package leads

import (
	"context"
	"errors"
	"fmt"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

// The pool of leads that arrived and found nobody to take them (the queue had
// no one available, or no queue serves the lead). It is released per
// organization (module LeadPoolModule). The audience sees the lead read-only
// and has to take it before doing anything; an administrator may also hand it
// to someone or ask the queue to try again.
//
// The database owns the pool: private.queue_pool_read_access and
// private.queue_pool_metadata answer for it exactly as they do for the pool of
// the queues with a calendar, so every existing guard applies unchanged.
const (
	LeadPoolModule           = "lead_pool"
	leadPoolAvailableEvent   = "lead_pool_available"
	leadPoolKind             = "unassigned"
	leadPoolClaimReason      = "lead_pool_claim"
	leadPoolAssignmentReason = "lead_pool_assignment"
	leadPoolHiddenContact    = ""
)

type leadPoolHold struct {
	HoldID, RoundRobinID, Reason  string
	Open                          bool
	ReleaseReason, ReleasedToUser string
}

// The caller holds the lead's write lock, so the entry cannot change under it.
func loadLeadPoolHoldForUpdate(ctx context.Context, tx pgx.Tx, organizationID, leadID string) (*leadPoolHold, error) {
	var hold leadPoolHold
	err := tx.QueryRow(ctx, `
		select hold_id::text, coalesce(round_robin_id::text, ''), reason, released_at is null,
		       coalesce(release_reason, ''), coalesce(released_to::text, '')
		from private.unassigned_lead_pool
		where organization_id = $1::uuid and lead_id = $2::uuid
		for update`, organizationID, leadID).Scan(&hold.HoldID, &hold.RoundRobinID, &hold.Reason, &hold.Open, &hold.ReleaseReason, &hold.ReleasedToUser)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &hold, nil
}

func isLeadPoolEntry(ctx context.Context, tx pgx.Tx, organizationID, leadID, holdID string) (bool, error) {
	var found bool
	err := tx.QueryRow(ctx, `select exists (
		select 1 from private.unassigned_lead_pool
		where organization_id = $1::uuid and lead_id = $2::uuid and hold_id = $3::uuid)`, organizationID, leadID, holdID).Scan(&found)
	return found, err
}

// The release trigger on leads reads who took the lead out of the pool and how.
func markLeadPoolRelease(ctx context.Context, tx pgx.Tx, reason, actorID string) error {
	_, err := tx.Exec(ctx, `select set_config('vimob.lead_pool_release', $1, true)`, reason+":"+actorID)
	return err
}

func insertLeadPoolTimelineEvent(ctx context.Context, tx pgx.Tx, organizationID, leadID, eventType, title string, metadata map[string]any) error {
	_, err := tx.Exec(ctx, `
		insert into public.lead_timeline_events (organization_id, lead_id, event_type, title, metadata, event_at)
		values ($1::uuid, $2::uuid, $3, $4, $5::jsonb, clock_timestamp())`,
		organizationID, leadID, eventType, title, jsonb(metadata))
	return err
}

// claimLeadPool makes the actor the owner of a lead of this pool. The first
// request wins; the same request repeated is answered as already done.
func (repo Repository) claimLeadPool(ctx context.Context, tx pgx.Tx, actor tenant.Context, leadID string, input claimQueuePoolInput) (bool, error) {
	current, err := repo.getLeadSnapshotForUpdate(ctx, tx, actor.OrganizationID, leadID)
	if err != nil {
		return false, err
	}
	hold, err := loadLeadPoolHoldForUpdate(ctx, tx, actor.OrganizationID, leadID)
	if err != nil {
		return false, err
	}
	if hold == nil || hold.HoldID != input.EpisodeID {
		return false, ErrQueuePoolConflict
	}
	if !hold.Open {
		if hold.ReleaseReason == "claimed" && hold.ReleasedToUser == actor.UserID && current.AssignedUserID == actor.UserID {
			return false, nil
		}
		return false, ErrQueuePoolConflict
	}
	access, err := queuePoolAccessAfterLeadLock(ctx, tx, actor.OrganizationID, leadID, &actor.UserID)
	if err != nil {
		return false, err
	}
	if access == nil || current.AssignedUserID != "" {
		// The pool was switched off or the lead was assigned by another path.
		return false, ErrQueuePoolConflict
	}
	if !*access {
		// Do not reveal whether a private pool contains this lead.
		return false, ErrLeadNotFound
	}
	teamID, err := repo.resolveLeadPoolClaimTeam(ctx, tx, actor, current)
	if err != nil {
		return false, err
	}
	if err := markLeadPoolRelease(ctx, tx, "claimed", actor.UserID); err != nil {
		return false, err
	}
	if err := repo.transferLeadAssignee(ctx, tx, actor, current, &actor.UserID, teamID, leadPoolClaimReason); err != nil {
		return false, err
	}
	actorName, _ := repo.getUserDisplayName(ctx, tx, actor.UserID)
	return true, insertLeadPoolTimelineEvent(ctx, tx, actor.OrganizationID, leadID, "lead_pool_claimed", "Lead pego no bolsão", map[string]any{
		"hold_id": hold.HoldID, "to_user_id": actor.UserID, "to_user_name": actorName, "actor_id": actor.UserID,
	})
}

// The lead keeps its team when the person who takes it belongs to it; otherwise
// it follows the person's own team, as a manual assignment does.
func (repo Repository) resolveLeadPoolClaimTeam(ctx context.Context, tx pgx.Tx, actor tenant.Context, current leadSnapshot) (string, error) {
	var teamID string
	err := tx.QueryRow(ctx, `
		select tm.team_id::text
		from public.organization_members om
		join public.users u on u.id = om.user_id and u.is_active
		join public.team_members tm on tm.organization_id = om.organization_id and tm.user_id = om.user_id
		  and tm.membership_generation = om.membership_generation and coalesce(tm.is_active, true)
		join public.teams t on t.id = tm.team_id and t.organization_id = tm.organization_id and coalesce(t.is_active, true)
		where om.organization_id = $1::uuid and om.user_id = $2::uuid and om.is_active and om.deleted_at is null
		order by (tm.team_id = $3::uuid) desc nulls last, tm.created_at asc nulls last, tm.team_id
		limit 1`, actor.OrganizationID, actor.UserID, nullableString(current.TeamID)).Scan(&teamID)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", nil
	}
	return teamID, err
}

// leadPoolAdminAction answers whether the actor may hand a lead of this pool to
// someone or send it back to the queue. handled is false when the lead is not
// in this pool (it is in the pool of a queue with a calendar), so the caller
// keeps its existing answer.
func (repo Repository) leadPoolAdminAction(ctx context.Context, tx pgx.Tx, actor tenant.Context, leadID string) (hold *leadPoolHold, handled bool, err error) {
	hold, err = loadLeadPoolHoldForUpdate(ctx, tx, actor.OrganizationID, leadID)
	if err != nil || hold == nil || !hold.Open {
		return nil, false, err
	}
	var allowed bool
	if err := tx.QueryRow(ctx, `
		select coalesce(private.queue_pool_read_access($1::uuid, $2::uuid, $3::uuid), false)
		   and private.unassigned_lead_pool_can_assign($1::uuid, $3::uuid)`,
		actor.OrganizationID, leadID, actor.UserID).Scan(&allowed); err != nil {
		return nil, true, err
	}
	if !allowed {
		return nil, true, tenant.ErrOrganizationAccessDenied
	}
	return hold, true, nil
}

// assignFromLeadPool is the administrator handing a lead of this pool to a person.
func (repo Repository) assignFromLeadPool(ctx context.Context, tx pgx.Tx, actor tenant.Context, current leadSnapshot, input assignInput) (bool, error) {
	hold, handled, err := repo.leadPoolAdminAction(ctx, tx, actor, current.ID)
	if err != nil || !handled {
		return handled, err
	}
	if input.AssignedUserID == nil || strings.TrimSpace(*input.AssignedUserID) == "" {
		return true, fmt.Errorf("%w: choose who will take this lead", ErrInvalidInput)
	}
	if err := validateLeadAssignmentRevision(current, input); err != nil {
		return true, err
	}
	teamID, err := repo.resolveManualAssignmentTeam(ctx, tx, actor, current, input.AssignedUserID)
	if err != nil {
		return true, err
	}
	if err := markLeadPoolRelease(ctx, tx, "assigned", actor.UserID); err != nil {
		return true, err
	}
	if err := repo.transferLeadAssignee(ctx, tx, actor, current, input.AssignedUserID, teamID, leadPoolAssignmentReason); err != nil {
		return true, err
	}
	targetName, _ := repo.getUserDisplayName(ctx, tx, *input.AssignedUserID)
	actorName, _ := repo.getUserDisplayName(ctx, tx, actor.UserID)
	return true, insertLeadPoolTimelineEvent(ctx, tx, actor.OrganizationID, current.ID, "lead_pool_assigned", "Lead do bolsão passado para um responsável", map[string]any{
		"hold_id": hold.HoldID, "to_user_id": *input.AssignedUserID, "to_user_name": targetName,
		"actor_id": actor.UserID, "actor_name": actorName,
	})
}

// Before the lead is taken, the people who can only take it see who the lead is
// and where it came from, not how to reach it. Administrators, who distribute
// the pool, see everything.
func hidesLeadPoolContact(pool *QueuePoolMetadata) bool {
	return pool != nil && pool.Kind == leadPoolKind && !pool.CanAssign
}

func redactLeadPoolContact(lead *Lead) {
	if !hidesLeadPoolContact(lead.QueuePool) {
		return
	}
	lead.Phone, lead.Email = leadPoolHiddenContact, leadPoolHiddenContact
}

func redactPipelineLeadPoolContact(lead *PipelineBoardLead) {
	if !hidesLeadPoolContact(lead.QueuePool) {
		return
	}
	lead.Phone, lead.Email = nil, nil
}

type leadPoolContactQueryer interface {
	Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error)
}

// The Contacts list and its export follow the same rule as the card.
func hideLeadPoolContacts(ctx context.Context, queryer leadPoolContactQueryer, actor tenant.Context, contacts []Contact) error {
	if len(contacts) == 0 {
		return nil
	}
	ids := make([]string, 0, len(contacts))
	for _, contact := range contacts {
		if contact.AssignedUserID == nil || strings.TrimSpace(*contact.AssignedUserID) == "" {
			ids = append(ids, contact.ID)
		}
	}
	if len(ids) == 0 {
		return nil
	}
	rows, err := queryer.Query(ctx, `
		select pooled.id::text
		from (
			select l.id, private.queue_pool_metadata(l.organization_id, l.id, $2::uuid) as pool
			from public.leads l
			where l.organization_id = $1::uuid and l.id = any($3::uuid[]) and l.assigned_user_id is null
			  and exists (
			    select 1 from public.organization_modules module
			    where module.organization_id = $1::uuid and lower(btrim(module.module_name)) = $5 and module.is_enabled)
		) pooled
		where pooled.pool->>'kind' = $4
		  and not coalesce((pooled.pool->>'canAssign')::boolean, false)`,
		actor.OrganizationID, actor.UserID, ids, leadPoolKind, LeadPoolModule)
	if err != nil {
		return fmt.Errorf("load lead pool contacts: %w", err)
	}
	defer rows.Close()
	hidden := map[string]bool{}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			return err
		}
		hidden[id] = true
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for index := range contacts {
		if hidden[contacts[index].ID] {
			contacts[index].Phone, contacts[index].Email, contacts[index].WhatsApp = nil, nil, nil
		}
	}
	return nil
}
