package leads

import (
	"context"
	"net/http"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/httpserver"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

// Transfer options feed the lead card's Transferir tab for anyone who may
// operate leads: the names of the active queues and which team each active
// member belongs to. Nothing here reveals how a queue is configured; that
// stays behind distribution_manage.

type transferOptionQueue struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type transferOptionMembership struct {
	UserID string `json:"user_id"`
	TeamID string `json:"team_id"`
}

type transferOptions struct {
	Queues      []transferOptionQueue      `json:"queues"`
	Memberships []transferOptionMembership `json:"memberships"`
}

const transferOptionQueuesSQL = `
	select rr.id::text, rr.name
	from public.round_robins rr
	where rr.organization_id = $1::uuid
	  and rr.deleted_at is null
	  and coalesce(rr.is_active, true) = true
	order by rr.name asc, rr.id asc
	limit 500`

const transferOptionMembershipsSQL = `
	select tm.user_id::text, tm.team_id::text
	from public.team_members tm
	join public.teams team
	  on team.id = tm.team_id
	 and team.organization_id = tm.organization_id
	 and coalesce(team.is_active, true) = true
	join public.organization_members om
	  on om.organization_id = tm.organization_id
	 and om.user_id = tm.user_id
	 and om.is_active = true
	 and om.deleted_at is null
	 and om.membership_generation = tm.membership_generation
	where tm.organization_id = $1::uuid
	  and coalesce(tm.is_active, true) = true
	order by tm.user_id asc, tm.team_id asc
	limit 5000`

func (handler Handler) ShowTransferOptions(w http.ResponseWriter, r *http.Request) {
	actor, ok := tenant.FromContext(r.Context())
	if !ok || actor.OrganizationID == "" || !actor.HasPermission(permissions.LeadOperate) {
		writeLeadError(w, r, tenant.ErrOrganizationAccessDenied)
		return
	}
	options, err := handler.repo.transferOptions(r.Context(), actor.OrganizationID)
	if err != nil {
		writeLeadError(w, r, err)
		return
	}
	httpserver.WriteJSON(w, http.StatusOK, map[string]transferOptions{"data": options})
}

func (repo Repository) transferOptions(ctx context.Context, organizationID string) (transferOptions, error) {
	options := transferOptions{Queues: []transferOptionQueue{}, Memberships: []transferOptionMembership{}}

	queues, err := repo.db.Pool().Query(ctx, transferOptionQueuesSQL, organizationID)
	if err != nil {
		return transferOptions{}, err
	}
	for queues.Next() {
		var queue transferOptionQueue
		if err := queues.Scan(&queue.ID, &queue.Name); err != nil {
			queues.Close()
			return transferOptions{}, err
		}
		options.Queues = append(options.Queues, queue)
	}
	queues.Close()
	if err := queues.Err(); err != nil {
		return transferOptions{}, err
	}

	memberships, err := repo.db.Pool().Query(ctx, transferOptionMembershipsSQL, organizationID)
	if err != nil {
		return transferOptions{}, err
	}
	defer memberships.Close()
	for memberships.Next() {
		var membership transferOptionMembership
		if err := memberships.Scan(&membership.UserID, &membership.TeamID); err != nil {
			return transferOptions{}, err
		}
		options.Memberships = append(options.Memberships, membership)
	}
	return options, memberships.Err()
}
