package users

import (
	"encoding/json"
	"errors"
)

const maxSummaryIDs = 100

type OrganizationUserListScope string

const (
	OrganizationUserListActive     OrganizationUserListScope = "active"
	OrganizationUserListManagement OrganizationUserListScope = "management"
	OrganizationUserListFilters    OrganizationUserListScope = "filters"
)

var (
	ErrInvalidInput              = errors.New("invalid user input")
	ErrGlobalProfileFields       = errors.New("global profile fields are not editable through a membership")
	ErrUserNotFound              = errors.New("user not found")
	ErrUserConflict              = errors.New("user conflict")
	ErrUserTeamMembershipChanged = errors.New("user team membership changed during removal")
	ErrAuthAdminNotConfigured    = errors.New("auth admin is not configured")
	ErrAuthAdminOperation        = errors.New("auth admin operation failed")
	ErrInvitationRequired        = errors.New("user creation requires invitation")
)

type Summary struct {
	ID        string  `json:"id"`
	Name      *string `json:"name"`
	AvatarURL *string `json:"avatar_url"`
}

type OrganizationUserOption struct {
	ID        string  `json:"id"`
	Name      string  `json:"name"`
	AvatarURL *string `json:"avatar_url"`
	Role      string  `json:"role"`
	IsActive  bool    `json:"is_active"`
}

type Envelope[T any] struct {
	Data T `json:"data"`
}

type User struct {
	ID                 string  `json:"id"`
	OrganizationID     *string `json:"organization_id"`
	HomeOrganizationID *string `json:"home_organization_id,omitempty"`
	Name               string  `json:"name"`
	Email              string  `json:"email"`
	Role               string  `json:"role"`
	AvatarURL          *string `json:"avatar_url"`
	IsActive           bool    `json:"is_active"`
	Whatsapp           *string `json:"whatsapp"`
	CreatedAt          string  `json:"created_at"`
	UpdatedAt          string  `json:"updated_at"`
	membershipActive   bool
}

type UserOrganization struct {
	OrganizationID   string  `json:"organization_id"`
	OrganizationName string  `json:"organization_name"`
	OrganizationLogo *string `json:"organization_logo"`
	MemberRole       string  `json:"member_role"`
	IsActive         bool    `json:"is_active"`
	JoinedAt         string  `json:"joined_at"`
	LastAccessedAt   *string `json:"last_accessed_at"`
}

type CreateUserRequest struct {
	Name     string  `json:"name"`
	Email    string  `json:"email"`
	Phone    *string `json:"phone"`
	Whatsapp *string `json:"whatsapp"`
	Endereco *string `json:"endereco"`
	Role     string  `json:"role"`
}

type CreateUserInput struct {
	Name     string
	Email    string
	Phone    *string
	Whatsapp *string
	Endereco *string
	Role     string
}

type CreateUserResult struct {
	Success           bool    `json:"success"`
	User              User    `json:"user"`
	GeneratedPassword *string `json:"generatedPassword,omitempty"`
	WhatsappSent      bool    `json:"whatsappSent"`
	WasMultiOrg       bool    `json:"wasMultiOrg"`
	WasOrphan         bool    `json:"wasOrphan"`
	Message           string  `json:"message,omitempty"`
}

type UpdateUserRequest struct {
	Updates UpdateUserPayload `json:"updates"`
}

type UpdateUserPayload struct {
	Role     *string `json:"role"`
	IsActive *bool   `json:"is_active"`

	// Detect legacy profile keys, even when older clients send explicit null.
	Name      json.RawMessage `json:"name"`
	AvatarURL json.RawMessage `json:"avatar_url"`
	Whatsapp  json.RawMessage `json:"whatsapp"`
}

type UpdateUserInput struct {
	Role     *string
	IsActive *bool
}

type MutateUserResult struct {
	Success bool `json:"success"`
	User    User `json:"user"`
}

type DeleteUserRequest struct {
	TransferLeadsToUserID      *string `json:"transfer_leads_to_user_id"`
	TransferPropertiesToUserID *string `json:"transfer_properties_to_user_id"`
}

type DeleteUserInput struct {
	TransferLeadsToUserID      *string
	TransferPropertiesToUserID *string
}

type DeleteUserImpact struct {
	Leads               int64 `json:"leads"`
	Properties          int64 `json:"properties"`
	WhatsAppSessions    int64 `json:"whatsapp_sessions"`
	Teams               int64 `json:"teams"`
	CustomRoles         int64 `json:"custom_roles"`
	PermissionOverrides int64 `json:"permission_overrides"`
	RoundRobinEntries   int64 `json:"round_robin_entries"`
}

type DeleteUserResult struct {
	Success bool             `json:"success"`
	Impact  DeleteUserImpact `json:"impact"`
}
