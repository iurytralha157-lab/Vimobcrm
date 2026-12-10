package authorization

import (
	"github.com/vimob-crm/vimob-crm/apps/api/internal/leadscope"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/permissions"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type LeadResource struct {
	AssignedUserID string
	TeamID         string
	// Nil follows normal lead scope. A private pool has a definitive audience.
	QueuePoolReadAccess *bool
}

func CanViewLead(context tenant.Context, lead LeadResource) bool {
	if lead.QueuePoolReadAccess != nil {
		return *lead.QueuePoolReadAccess
	}
	if leadscope.CanViewAll(context) {
		return true
	}
	if lead.AssignedUserID != "" && lead.AssignedUserID == context.UserID && leadscope.CanViewOwn(context) {
		return true
	}
	if !leadscope.CanViewTeam(context) {
		return false
	}
	return (lead.AssignedUserID == "" && lead.TeamID != "" && context.LeadsTeam(lead.TeamID)) ||
		(lead.AssignedUserID != "" && context.LeadsUser(lead.AssignedUserID))
}

func CanOperateLead(context tenant.Context, lead LeadResource) bool {
	return canMutateLead(context, lead) && context.HasPermission(permissions.LeadOperate)
}

// CanProgressLead allows stage moves and activity on a lead the actor may operate.
func CanProgressLead(context tenant.Context, lead LeadResource) bool {
	if lead.QueuePoolReadAccess != nil || !context.HasPermission(permissions.LeadOperate) {
		return false
	}
	return canMutateLead(context, lead) ||
		(len(context.LedTeamIDs) > 0 && leadscope.CanViewTeam(context) &&
			lead.AssignedUserID != "" && context.LeadsUser(lead.AssignedUserID))
}

func CanDeleteLead(context tenant.Context, lead LeadResource) bool {
	return canMutateLead(context, lead) && context.HasPermission(permissions.LeadDelete)
}

// CanUseLeadForMutation checks the original resource scope when a caller has
// already checked the permission for its specific write operation.
func CanUseLeadForMutation(context tenant.Context, lead LeadResource) bool {
	return canMutateLead(context, lead)
}

// A leader operates every lead of a broker they currently lead, whichever team
// the lead was recorded under. A broker in two teams answers to both leaders,
// so the recorded team must not lock one of them out of the lead.
func canMutateLead(context tenant.Context, lead LeadResource) bool {
	// Pool visibility grants the dedicated claim action, not general edits.
	if lead.QueuePoolReadAccess != nil {
		return false
	}
	if !CanViewLead(context, lead) {
		return false
	}
	if leadscope.CanViewAll(context) {
		return true
	}
	if lead.AssignedUserID != "" && lead.AssignedUserID == context.UserID && leadscope.CanViewOwn(context) {
		return true
	}
	if !leadscope.CanViewTeam(context) {
		return false
	}
	if lead.TeamID != "" && context.LeadsTeam(lead.TeamID) {
		return true
	}
	return lead.AssignedUserID != "" && context.LeadsUser(lead.AssignedUserID) &&
		(lead.TeamID == "" || len(context.LedTeamIDs) > 0)
}

func CanCreateLead(context tenant.Context) bool {
	return context.IsOrganizationMember() && context.HasPermission(permissions.LeadCreate)
}
