package meta

import (
	"errors"
	"time"
)

var (
	ErrInvalidInput                  = errors.New("invalid meta webhook input")
	ErrInvalidSignature              = errors.New("invalid meta webhook signature")
	ErrMissingAppSecret              = errors.New("missing meta app secret")
	ErrMissingVerifyToken            = errors.New("missing meta webhook verify token")
	ErrAmbiguousLeadgenRoute         = errors.New("ambiguous connected Meta integration for lead form")
	ErrAmbiguousMessagingIntegration = errors.New("ambiguous connected Meta integration for messaging destination")
)

type Config struct {
	AppSecret                               string
	WebhookVerifyToken                      string
	GraphVersion                            string
	GraphBaseURL                            string
	ConversionFeedbackWorkerEnabled         bool
	ConversionFeedbackWorkerInterval        time.Duration
	ConversionFeedbackWorkerBatch           int
	ConversionFeedbackWorkerLease           time.Duration
	ConversionFeedbackRequestTimeout        time.Duration
	ConversionFeedbackPartnerAgent          string
	ConversionFeedbackAppSecretProofEnabled bool
}

type Envelope[T any] struct {
	Data T `json:"data"`
}

type WebhookResponse struct {
	OK               bool              `json:"ok"`
	EventID          string            `json:"eventId,omitempty"`
	Processed        int               `json:"processed"`
	Results          []LeadgenResult   `json:"results,omitempty"`
	MessagingResults []MessagingResult `json:"messagingResults,omitempty"`
	Warnings         []string          `json:"warnings,omitempty"`
}

type LeadgenResult struct {
	Status         string `json:"status"`
	OrganizationID string `json:"organizationId,omitempty"`
	LeadID         string `json:"leadId,omitempty"`
	LeadgenID      string `json:"leadgenId,omitempty"`
	FormID         string `json:"formId,omitempty"`
	PageID         string `json:"pageId,omitempty"`
	Reentry        bool   `json:"reentry,omitempty"`
	DetailsPending bool   `json:"detailsPending,omitempty"`
	Error          string `json:"error,omitempty"`
	itemReason     string
	durableSignal  bool
}

type MessagingResult struct {
	Status            string `json:"status"`
	OrganizationID    string `json:"organizationId,omitempty"`
	ConversationID    string `json:"conversationId,omitempty"`
	MessageID         string `json:"messageId,omitempty"`
	ExternalMessageID string `json:"externalMessageId,omitempty"`
	PageID            string `json:"pageId,omitempty"`
	Platform          string `json:"platform,omitempty"`
	Error             string `json:"error,omitempty"`
	itemReason        string
}

type webhookEventContext struct {
	Object          string
	PageID          string
	FormID          string
	LeadgenID       string
	ProviderEventID string
	EventType       string
}

// While the receipt is processing, the database's retry timestamp is the
// lease expiry and identifies the attempt that may commit or settle it.
type webhookEventClaim struct {
	ID        string
	ExpiresAt time.Time
}

type webhookEventJob struct {
	Claim              webhookEventClaim
	Payload            map[string]any
	ReceivedAt         time.Time
	Outcomes           map[string]webhookItemOutcome
	invalidCheckpoints bool
}

type leadgenChange struct {
	PageID      string
	FormID      string
	LeadgenID   string
	CreatedTime string
	Raw         map[string]any
}

type fieldData struct {
	Name   string
	Values []string
}

type metaIntegration struct {
	ID             string
	OrganizationID string
	RouteRevision  int64
	PageID         *string
	PageName       *string
	AccessToken    *string
	PipelineID     *string
	StageID        *string
	AssignedUserID *string
	DefaultStatus  *string
	FieldMapping   map[string]string
}

type metaFormConfig struct {
	ID                 string
	OrganizationID     string
	IntegrationID      string
	RouteRevision      int64
	PageID             *string
	FormID             string
	FormName           *string
	PipelineID         *string
	StageID            *string
	DefaultStatus      *string
	AssignedUserID     *string
	RoundRobinID       *string
	PropertyID         *string
	Purpose            *string
	Source             *string
	SourceDetails      *string
	DefaultValues      map[string]any
	AutoTags           []string
	FieldMapping       map[string]string
	CustomFieldsConfig []string
}

type resolvedDestination struct {
	PipelineID             *string
	StageID                *string
	AssignedUserID         *string
	TeamID                 *string
	RoundRobinID           *string
	RoundRobinResolved     bool
	PreservedQueueIdentity bool
	RoundRobinMemberID     *string
	ReentryBehavior        string
	RedistributionSettings map[string]any
	TagIDs                 []string
}

type leadData struct {
	Name             string
	NameFromProvider bool
	MappingReview    []string
	Email            *string
	Phone            *string
	Message          *string
	Cargo            *string
	Empresa          *string
	Cidade           *string
	Bairro           *string
	Custom           map[string]any
	RawFields        map[string]any
	Meta             map[string]any
}
