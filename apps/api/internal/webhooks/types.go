package webhooks

import "errors"

var (
	ErrInvalidInput             = errors.New("invalid webhook input")
	ErrInvalidToken             = errors.New("invalid webhook token")
	ErrWebhookNotFound          = errors.New("webhook not found")
	ErrRateLimited              = errors.New("webhook rate limit exceeded")
	ErrIdempotencyConflict      = errors.New("webhook idempotency key was reused with different payload")
	ErrWebhookBacklogNotDrained = errors.New("outgoing webhook backlog is not drained")
	// ErrIntakeDestinationNotReady: the fixed broker needs migration 20261218030000.
	ErrIntakeDestinationNotReady = errors.New("intake destination columns are not ready")
)

type Envelope[T any] struct {
	Data T `json:"data"`
}

type WebhookRequest struct {
	Name             *string  `json:"name"`
	Type             *string  `json:"type"`
	IsActive         *bool    `json:"is_active"`
	TargetPipelineID *string  `json:"target_pipeline_id"`
	TargetTeamID     *string  `json:"target_team_id"`
	TargetStageID    *string  `json:"target_stage_id"`
	TargetTagIDs     []string `json:"target_tag_ids"`
	TargetPropertyID *string  `json:"target_property_id"`
	// TargetUserID is a fixed broker (needs migration 20261218030000). For
	// target_pipeline_id, target_stage_id, target_team_id and target_user_id an
	// empty string clears the value; leaving the key out keeps it.
	TargetUserID  *string           `json:"target_user_id"`
	FieldMapping  map[string]string `json:"field_mapping"`
	WebhookURL    *string           `json:"webhook_url"`
	TriggerEvents []string          `json:"trigger_events"`
	BacklogPolicy *string           `json:"backlog_policy"`
}

type IncomingLeadResult struct {
	OK             bool   `json:"ok"`
	OrganizationID string `json:"-"`
	LeadID         string `json:"leadId"`
	Reentry        bool   `json:"reentry"`
	Idempotent     bool   `json:"idempotent,omitempty"`
	Message        string `json:"message"`
}

type incomingWebhook struct {
	ID               string            `json:"id"`
	OrganizationID   string            `json:"organization_id"`
	Name             string            `json:"name"`
	TargetPipelineID *string           `json:"target_pipeline_id"`
	TargetTeamID     *string           `json:"target_team_id"`
	TargetStageID    *string           `json:"target_stage_id"`
	TargetTagIDs     []string          `json:"target_tag_ids"`
	TargetPropertyID *string           `json:"target_property_id"`
	TargetUserID     *string           `json:"target_user_id"`
	FieldMapping     map[string]string `json:"field_mapping"`
}

// APIKeyDestination is where leads created with one API key go. Empty fields:
// the default funnel and the distribution queues decide.
type APIKeyDestination struct {
	PipelineID string
	StageID    string
	UserID     string
}

type leadIngressOptions struct {
	Source                string
	Provider              string
	ProviderEventID       *string
	SourceWebhookID       *string
	IncrementWebhookStats bool
	RequirePhone          bool
}
