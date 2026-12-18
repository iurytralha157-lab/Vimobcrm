package roundrobin

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/pgvalue"
)

var (
	ErrInvalidInput          = errors.New("invalid round robin input")
	ErrInvalidReference      = errors.New("invalid round robin reference")
	ErrRoundRobinNotFound    = errors.New("round robin not found")
	ErrRuleNotFound          = errors.New("round robin rule not found")
	ErrMemberNotFound        = errors.New("round robin member not found")
	ErrNoChanges             = errors.New("no round robin changes provided")
	ErrConditionConflict     = errors.New("round robin condition conflict")
	ErrPendingWhatsAppIntake = errors.New("round robin has pending WhatsApp intake")
)

const (
	autoTagIDsSettingKey                    = "auto_tag_ids"
	maxQueueAutoTagIDs                      = 50
	whatsAppDistributionAutoReplyEnabledKey = "whatsapp_distribution_auto_reply_enabled"
	whatsAppDistributionAutoReplyMessageKey = "whatsapp_distribution_auto_reply_message"
	whatsAppDistributionAutoReplyDelayKey   = "whatsapp_distribution_auto_reply_delay_seconds"
	defaultWhatsAppDistributionAutoReply    = "Olá! Recebemos seu interesse em um de nossos imóveis. Um de nossos corretores já foi acionado e falará com você por aqui em breve."
	defaultWhatsAppDistributionReplyDelay   = 30
	maxWhatsAppDistributionAutoReplyLength  = 4000
	maxWhatsAppDistributionReplyDelay       = 3600
)

type ConditionConflictError struct {
	QueueName string
}

func (err ConditionConflictError) Error() string {
	queueName := strings.TrimSpace(err.QueueName)
	if queueName == "" {
		return "Esta condição de entrada já está sendo usada em outra fila de distribuição."
	}
	return fmt.Sprintf("Esta condição de entrada já está sendo usada na fila %q. Altere a regra ou edite a fila existente.", queueName)
}

func (ConditionConflictError) Unwrap() error {
	return ErrConditionConflict
}

type RoundRobin struct {
	EligibleUserCount *int             `json:"eligibleUserCount,omitempty"`
	Revision          int64            `json:"revision"`
	ID                string           `json:"id"`
	OrganizationID    string           `json:"organizationId"`
	Name              string           `json:"name"`
	IsActive          bool             `json:"isActive"`
	LastAssignedIndex int              `json:"lastAssignedIndex"`
	CreatedBy         string           `json:"createdBy,omitempty"`
	CreatedByUser     *UserSummary     `json:"createdByUser,omitempty"`
	Strategy          string           `json:"strategy"`
	LeadsDistributed  int64            `json:"leadsDistributed"`
	TargetPipelineID  string           `json:"targetPipelineId,omitempty"`
	TargetStageID     string           `json:"targetStageId,omitempty"`
	Settings          map[string]any   `json:"settings,omitempty"`
	ReentryBehavior   string           `json:"reentryBehavior,omitempty"`
	TargetPipeline    *PipelineSummary `json:"targetPipeline,omitempty"`
	TargetStage       *StageSummary    `json:"targetStage,omitempty"`
	Rules             []Rule           `json:"rules"`
	Members           []Member         `json:"members"`
	CreatedAt         time.Time        `json:"createdAt"`
	UpdatedAt         time.Time        `json:"updatedAt"`
}

type UserSummary struct {
	ID        string `json:"id"`
	Name      string `json:"name,omitempty"`
	Email     string `json:"email,omitempty"`
	AvatarURL string `json:"avatarUrl,omitempty"`
}

type HistoryUser struct {
	ID        string  `json:"id"`
	Name      *string `json:"name"`
	Email     *string `json:"email"`
	AvatarURL *string `json:"avatar_url"`
}

type HistoryEvent struct {
	ID          string         `json:"id"`
	Action      string         `json:"action"`
	EntityType  string         `json:"entity_type"`
	EntityID    string         `json:"entity_id"`
	OldData     map[string]any `json:"old_data"`
	NewData     map[string]any `json:"new_data"`
	Diff        map[string]any `json:"diff"`
	CreatedAt   time.Time      `json:"created_at"`
	User        *HistoryUser   `json:"user"`
	SubjectUser *HistoryUser   `json:"subject_user"`
}

type PipelineSummary struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}

type StageSummary struct {
	ID    string `json:"id"`
	Name  string `json:"name"`
	Color string `json:"color,omitempty"`
}

type WhatsAppSessionOption struct {
	ID           string `json:"id"`
	InstanceName string `json:"instanceName"`
	DisplayName  string `json:"displayName,omitempty"`
	PhoneNumber  string `json:"phoneNumber,omitempty"`
	Status       string `json:"status"`
	Provider     string `json:"provider"`
	IsActive     bool   `json:"isActive"`
}

type MetaFormOption struct {
	ConfigID             string `json:"configId"`
	FormID               string `json:"formId"`
	FormName             string `json:"formName,omitempty"`
	PageID               string `json:"pageId,omitempty"`
	PageName             string `json:"pageName,omitempty"`
	RoundRobinID         string `json:"roundRobinId,omitempty"`
	IsActive             bool   `json:"isActive"`
	IntegrationConnected bool   `json:"integrationConnected"`
}

type Rule struct {
	QueueRevision int64          `json:"queueRevision,omitempty"`
	ID            string         `json:"id"`
	RoundRobinID  string         `json:"roundRobinId"`
	MatchType     string         `json:"matchType"`
	MatchValue    string         `json:"matchValue"`
	Match         map[string]any `json:"match,omitempty"`
	Priority      int            `json:"priority"`
	IsActive      bool           `json:"isActive"`
	CreatedAt     time.Time      `json:"createdAt"`
	UpdatedAt     time.Time      `json:"updatedAt"`
}

type Member struct {
	QueueRevision int64        `json:"queueRevision,omitempty"`
	ID            string       `json:"id"`
	RoundRobinID  string       `json:"roundRobinId"`
	UserID        string       `json:"userId,omitempty"`
	TeamID        string       `json:"teamId,omitempty"`
	Position      int          `json:"position"`
	Weight        int          `json:"weight"`
	IsActive      bool         `json:"isActive"`
	User          *UserSummary `json:"user,omitempty"`
	LeadsCount    int64        `json:"leadsCount"`
}

type patchString struct {
	Set   bool
	Value *string
}

type patchBool struct {
	Set   bool
	Value *bool
}

type patchObject struct {
	Set   bool
	Value map[string]any
}

type CreateRequest struct {
	IdempotencyKey   string           `json:"-"`
	Name             string           `json:"name"`
	Strategy         string           `json:"strategy,omitempty"`
	TargetPipelineID string           `json:"targetPipelineId,omitempty"`
	TargetStageID    string           `json:"targetStageId,omitempty"`
	IsActive         *bool            `json:"isActive,omitempty"`
	Settings         map[string]any   `json:"settings,omitempty"`
	ReentryBehavior  string           `json:"reentryBehavior,omitempty"`
	Conditions       []ConditionInput `json:"conditions,omitempty"`
	Rules            []RuleInput      `json:"rules,omitempty"`
	Members          []MemberInput    `json:"members,omitempty"`
}

type UpdateRequest struct {
	ExpectedRevision *int64           `json:"expectedRevision"`
	Name             patchString      `json:"name,omitempty"`
	Strategy         patchString      `json:"strategy,omitempty"`
	TargetPipelineID patchString      `json:"targetPipelineId,omitempty"`
	TargetStageID    patchString      `json:"targetStageId,omitempty"`
	IsActive         patchBool        `json:"isActive,omitempty"`
	Settings         patchObject      `json:"settings,omitempty"`
	ReentryBehavior  patchString      `json:"reentryBehavior,omitempty"`
	Conditions       []ConditionInput `json:"conditions,omitempty"`
	ConditionsSet    bool             `json:"-"`
	Rules            []RuleInput      `json:"rules,omitempty"`
	RulesSet         bool             `json:"-"`
	Members          []MemberInput    `json:"members,omitempty"`
	MembersSet       bool             `json:"-"`
}

type RuleRequest struct {
	ExpectedRevision *int64         `json:"expectedRevision"`
	RoundRobinID     string         `json:"roundRobinId,omitempty"`
	MatchType        string         `json:"matchType"`
	MatchValue       string         `json:"matchValue"`
	Match            map[string]any `json:"match,omitempty"`
	Priority         *int           `json:"priority,omitempty"`
	IsActive         *bool          `json:"isActive,omitempty"`
}

type UpdateRuleRequest struct {
	ExpectedRevision *int64      `json:"expectedRevision"`
	MatchType        patchString `json:"matchType,omitempty"`
	MatchValue       patchString `json:"matchValue,omitempty"`
	Match            patchObject `json:"match,omitempty"`
	Priority         *int        `json:"priority,omitempty"`
	IsActive         patchBool   `json:"isActive,omitempty"`
}

type MemberRequest struct {
	ExpectedRevision *int64 `json:"expectedRevision"`
	UserID           string `json:"userId,omitempty"`
	TeamID           string `json:"teamId,omitempty"`
	Type             string `json:"type,omitempty"`
	EntityID         string `json:"entityId,omitempty"`
	Weight           *int   `json:"weight,omitempty"`
	Position         *int   `json:"position,omitempty"`
	IsActive         *bool  `json:"isActive,omitempty"`
}

type UpdateMemberRequest struct {
	ExpectedRevision *int64    `json:"expectedRevision"`
	Weight           *int      `json:"weight,omitempty"`
	Position         *int      `json:"position,omitempty"`
	IsActive         patchBool `json:"isActive,omitempty"`
}

type ConditionInput struct {
	Priority  *int     `json:"priority,omitempty"`
	ID        string   `json:"id,omitempty"`
	Type      string   `json:"type"`
	Values    []string `json:"values"`
	SessionID string   `json:"sessionId,omitempty"`
}

type RuleInput struct {
	ID         string         `json:"id,omitempty"`
	MatchType  string         `json:"matchType,omitempty"`
	MatchValue string         `json:"matchValue,omitempty"`
	Match      map[string]any `json:"match,omitempty"`
	Priority   *int           `json:"priority,omitempty"`
	IsActive   *bool          `json:"isActive,omitempty"`
}

type MemberInput struct {
	IsActive *bool  `json:"isActive,omitempty"`
	ID       string `json:"id,omitempty"`
	Type     string `json:"type,omitempty"`
	EntityID string `json:"entityId,omitempty"`
	UserID   string `json:"userId,omitempty"`
	TeamID   string `json:"teamId,omitempty"`
	Weight   *int   `json:"weight,omitempty"`
}

type createInput struct {
	IdempotencyKey   string
	Name             string
	Strategy         string
	TargetPipelineID *string
	TargetStageID    *string
	IsActive         bool
	Settings         map[string]any
	ReentryBehavior  string
	Rules            []ruleInput
	Members          []memberInput
}

type updateInput struct {
	ExpectedRevision *int64
	Name             patchString
	Strategy         patchString
	TargetPipelineID patchString
	TargetStageID    patchString
	IsActive         patchBool
	Settings         patchObject
	ReentryBehavior  patchString
	Rules            []ruleInput
	RulesSet         bool
	Members          []memberInput
	MembersSet       bool
}

type ruleInput struct {
	MatcherUnchanged bool `json:"-"`
	ID               string
	MatchType        string
	MatchValue       string
	Match            map[string]any
	Priority         int
	PrioritySet      bool
	IsActive         bool
	IsActiveSet      bool
}

type memberInput struct {
	IsActive  *bool
	ID        string
	Type      string
	EntityID  string
	UserID    *string
	TeamID    *string
	Weight    int
	WeightSet bool
}

type ruleMutationInput struct {
	ExpectedRevision *int64
	RoundRobinID     string
	MatchType        string
	MatchValue       string
	Match            map[string]any
	Priority         int
	IsActive         bool
}

type updateRuleInput struct {
	ExpectedRevision *int64
	MatchType        patchString
	MatchValue       patchString
	Match            patchObject
	Priority         *int
	IsActive         patchBool
}

type memberMutationInput struct {
	ExpectedRevision *int64
	UserID           *string
	TeamID           *string
	Type             string
	EntityID         string
	Weight           int
	Position         *int
	IsActive         bool
}

type updateMemberInput struct {
	ExpectedRevision *int64
	Weight           *int
	Position         *int
	IsActive         patchBool
}

func (field *patchString) UnmarshalJSON(data []byte) error {
	field.Set = true
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		field.Value = nil
		return nil
	}

	var value string
	if err := json.Unmarshal(data, &value); err != nil {
		return fmt.Errorf("%w: expected string or null", ErrInvalidInput)
	}
	field.Value = &value
	return nil
}

func (field *patchBool) UnmarshalJSON(data []byte) error {
	field.Set = true
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		field.Value = nil
		return nil
	}

	var value bool
	if err := json.Unmarshal(data, &value); err != nil {
		return fmt.Errorf("%w: expected boolean or null", ErrInvalidInput)
	}
	field.Value = &value
	return nil
}

func (field *patchObject) UnmarshalJSON(data []byte) error {
	field.Set = true
	if bytes.Equal(bytes.TrimSpace(data), []byte("null")) {
		field.Value = nil
		return nil
	}

	var value map[string]any
	if err := json.Unmarshal(data, &value); err != nil {
		return fmt.Errorf("%w: expected object or null", ErrInvalidInput)
	}
	field.Value = value
	return nil
}

func (request *UpdateRequest) UnmarshalJSON(data []byte) error {
	type alias UpdateRequest
	var raw map[string]json.RawMessage
	if err := json.Unmarshal(data, &raw); err != nil {
		return err
	}

	var decoded alias
	if err := json.Unmarshal(data, &decoded); err != nil {
		return err
	}
	*request = UpdateRequest(decoded)
	_, request.ConditionsSet = raw["conditions"]
	_, request.RulesSet = raw["rules"]
	_, request.MembersSet = raw["members"]
	return nil
}

func (request CreateRequest) Validate() (createInput, error) {
	name := trimMax(request.Name, 120)
	if len([]rune(name)) < 2 {
		return createInput{}, fmt.Errorf("%w: name must have at least 2 characters", ErrInvalidInput)
	}

	strategy := normalizeStrategy(request.Strategy)
	isActive := true
	if request.IsActive != nil {
		isActive = *request.IsActive
	}

	input := createInput{
		IdempotencyKey:  request.IdempotencyKey,
		Name:            name,
		Strategy:        strategy,
		IsActive:        isActive,
		Settings:        normalizeObject(request.Settings),
		ReentryBehavior: normalizeReentryBehavior(request.ReentryBehavior),
	}
	settings, err := normalizeQueueSettings(input.Settings)
	if err != nil {
		return createInput{}, err
	}
	input.Settings = settings

	if request.TargetPipelineID != "" {
		value, ok := normalizeUUID(request.TargetPipelineID)
		if !ok {
			return createInput{}, fmt.Errorf("%w: targetPipelineId is invalid", ErrInvalidInput)
		}
		input.TargetPipelineID = &value
	}
	if request.TargetStageID != "" {
		value, ok := normalizeUUID(request.TargetStageID)
		if !ok {
			return createInput{}, fmt.Errorf("%w: targetStageId is invalid", ErrInvalidInput)
		}
		input.TargetStageID = &value
	}

	rules, err := normalizeRuleInputs(request.Conditions, request.Rules)
	if err != nil {
		return createInput{}, err
	}
	input.Rules = rules

	members, err := normalizeMemberInputs(request.Members)
	if err != nil {
		return createInput{}, err
	}
	input.Members = members
	if err := validateNewQueueCollectionSizes(input.Members, input.Rules); err != nil {
		return createInput{}, err
	}

	return input, nil
}

func (request UpdateRequest) Validate() (updateInput, error) {
	input := updateInput{
		ExpectedRevision: request.ExpectedRevision,
		Name:             validatePatchString(request.Name, 120),
		Strategy:         validatePatchString(request.Strategy, 40),
		TargetPipelineID: request.TargetPipelineID,
		TargetStageID:    request.TargetStageID,
		IsActive:         request.IsActive,
		Settings:         request.Settings,
		ReentryBehavior:  validatePatchString(request.ReentryBehavior, 40),
		RulesSet:         request.ConditionsSet || request.RulesSet,
		MembersSet:       request.MembersSet,
	}

	if input.Name.Set && (input.Name.Value == nil || len([]rune(*input.Name.Value)) < 2) {
		return updateInput{}, fmt.Errorf("%w: name must have at least 2 characters", ErrInvalidInput)
	}

	if input.Strategy.Set && input.Strategy.Value != nil {
		value := normalizeStrategy(*input.Strategy.Value)
		input.Strategy.Value = &value
	}

	if input.TargetPipelineID.Set && input.TargetPipelineID.Value != nil {
		value, ok := normalizeUUID(*input.TargetPipelineID.Value)
		if !ok {
			return updateInput{}, fmt.Errorf("%w: targetPipelineId is invalid", ErrInvalidInput)
		}
		input.TargetPipelineID.Value = &value
	}
	if input.TargetStageID.Set && input.TargetStageID.Value != nil {
		value, ok := normalizeUUID(*input.TargetStageID.Value)
		if !ok {
			return updateInput{}, fmt.Errorf("%w: targetStageId is invalid", ErrInvalidInput)
		}
		input.TargetStageID.Value = &value
	}

	if input.ReentryBehavior.Set && input.ReentryBehavior.Value != nil {
		value := normalizeReentryBehavior(*input.ReentryBehavior.Value)
		input.ReentryBehavior.Value = &value
	}
	if input.Settings.Set {
		settings, err := normalizeQueueSettings(input.Settings.Value)
		if err != nil {
			return updateInput{}, err
		}
		input.Settings.Value = settings
	}

	if input.RulesSet {
		rules, err := normalizeRuleInputs(request.Conditions, request.Rules)
		if err != nil {
			return updateInput{}, err
		}
		input.Rules = rules
	}

	if input.MembersSet {
		members, err := normalizeMemberInputs(request.Members)
		if err != nil {
			return updateInput{}, err
		}
		input.Members = members
	}

	if !input.hasChanges() {
		return updateInput{}, ErrNoChanges
	}

	return input, nil
}

func (request RuleRequest) Validate(pathRoundRobinID string) (ruleMutationInput, error) {
	roundRobinID := pathRoundRobinID
	if roundRobinID == "" {
		roundRobinID = request.RoundRobinID
	}
	value, ok := normalizeUUID(roundRobinID)
	if !ok {
		return ruleMutationInput{}, fmt.Errorf("%w: roundRobinId is invalid", ErrInvalidInput)
	}

	rule, err := normalizeRuleInput(RuleInput{
		MatchType:  request.MatchType,
		MatchValue: request.MatchValue,
		Match:      request.Match,
		Priority:   request.Priority,
		IsActive:   request.IsActive,
	}, 0)
	if err != nil {
		return ruleMutationInput{}, err
	}

	return ruleMutationInput{
		ExpectedRevision: request.ExpectedRevision,
		RoundRobinID:     value,
		MatchType:        rule.MatchType,
		MatchValue:       rule.MatchValue,
		Match:            rule.Match,
		Priority:         rule.Priority,
		IsActive:         rule.IsActive,
	}, nil
}

func (request UpdateRuleRequest) Validate() (updateRuleInput, error) {
	input := updateRuleInput{
		ExpectedRevision: request.ExpectedRevision,
		MatchType:        validatePatchString(request.MatchType, 80),
		MatchValue:       request.MatchValue,
		Match:            request.Match,
		Priority:         request.Priority,
		IsActive:         request.IsActive,
	}

	if input.MatchType.Set && (input.MatchType.Value == nil || *input.MatchType.Value == "") {
		return updateRuleInput{}, fmt.Errorf("%w: matchType is required", ErrInvalidInput)
	}
	if input.Priority != nil && (*input.Priority < 0 || *input.Priority > 2147483647) {
		return updateRuleInput{}, fmt.Errorf("%w: rule priority is invalid", ErrInvalidInput)
	}

	if !input.MatchType.Set && !input.MatchValue.Set && !input.Match.Set && input.Priority == nil && !input.IsActive.Set {
		return updateRuleInput{}, ErrNoChanges
	}

	return input, nil
}

func (request MemberRequest) Validate() (memberMutationInput, error) {
	weight := 1
	if request.Weight != nil {
		if *request.Weight < 1 || *request.Weight > 1000 {
			return memberMutationInput{}, fmt.Errorf("%w: weight must be between 1 and 1000", ErrInvalidInput)
		}
		weight = *request.Weight
	}

	input := memberMutationInput{
		ExpectedRevision: request.ExpectedRevision,
		Type:             strings.TrimSpace(request.Type),
		EntityID:         strings.TrimSpace(request.EntityID),
		Weight:           weight,
		Position:         request.Position,
		IsActive:         true,
	}
	if request.IsActive != nil {
		input.IsActive = *request.IsActive
	}

	if input.Type == "" {
		if request.UserID != "" {
			input.Type = "user"
			input.EntityID = request.UserID
		} else if request.TeamID != "" {
			input.Type = "team"
			input.EntityID = request.TeamID
		} else {
			input.Type = "user"
		}
	}
	if input.EntityID == "" {
		if input.Type == "team" {
			input.EntityID = request.TeamID
		} else {
			input.EntityID = request.UserID
		}
	}

	entityID, ok := normalizeUUID(input.EntityID)
	if !ok {
		return memberMutationInput{}, fmt.Errorf("%w: member entity id is invalid", ErrInvalidInput)
	}
	input.EntityID = entityID

	switch input.Type {
	case "user":
		input.UserID = &entityID
		if strings.TrimSpace(request.TeamID) != "" {
			teamID, valid := normalizeUUID(request.TeamID)
			if !valid {
				return memberMutationInput{}, fmt.Errorf("%w: member team id is invalid", ErrInvalidInput)
			}
			input.TeamID = &teamID
		}
	case "team":
		input.TeamID = &entityID
	default:
		return memberMutationInput{}, fmt.Errorf("%w: member type is invalid", ErrInvalidInput)
	}

	return input, nil
}

func (request UpdateMemberRequest) Validate() (updateMemberInput, error) {
	if request.Weight != nil && (*request.Weight < 1 || *request.Weight > 1000) {
		return updateMemberInput{}, fmt.Errorf("%w: weight must be between 1 and 1000", ErrInvalidInput)
	}
	if request.Position != nil && (*request.Position < 0 || *request.Position > 2147483647) {
		return updateMemberInput{}, fmt.Errorf("%w: position must fit a non-negative database integer", ErrInvalidInput)
	}
	if request.Weight == nil && request.Position == nil && !request.IsActive.Set {
		return updateMemberInput{}, ErrNoChanges
	}
	return updateMemberInput(request), nil
}

func (input updateInput) hasChanges() bool {
	return input.Name.Set ||
		input.Strategy.Set ||
		input.TargetPipelineID.Set ||
		input.TargetStageID.Set ||
		input.IsActive.Set ||
		input.Settings.Set ||
		input.ReentryBehavior.Set ||
		input.RulesSet ||
		input.MembersSet
}

func normalizeRuleInputs(conditions []ConditionInput, rules []RuleInput) ([]ruleInput, error) {
	out := make([]ruleInput, 0, len(conditions)+len(rules))
	for index, condition := range conditions {
		rule, err := condition.toRuleInput(index)
		if err != nil {
			return nil, err
		}
		if rule.MatchValue == "" {
			continue
		}
		out = append(out, rule)
	}

	offset := len(out)
	for index, rule := range rules {
		normalized, err := normalizeRuleInput(rule, offset+index)
		if err != nil {
			return nil, err
		}
		if normalized.MatchValue == "" {
			continue
		}
		out = append(out, normalized)
	}

	return out, nil
}

func (condition ConditionInput) toRuleInput(index int) (ruleInput, error) {
	matchType := trimMax(condition.Type, 80)
	if matchType == "" {
		return ruleInput{}, fmt.Errorf("%w: condition type is required", ErrInvalidInput)
	}

	values := make([]string, 0, len(condition.Values))
	for _, value := range condition.Values {
		value = trimMax(value, 180)
		if value != "" {
			values = append(values, value)
		}
	}
	if matchType == whatsappMessageContainsConditionType && len(values) > 1 {
		return ruleInput{}, fmt.Errorf("%w: WhatsApp message condition accepts one value", ErrInvalidInput)
	}
	match := buildRuleMatch(matchType, values)
	if matchType == whatsappMessageContainsConditionType && len(values) > 0 {
		sessionID, ok := normalizeUUID(condition.SessionID)
		if !ok {
			return ruleInput{}, fmt.Errorf("%w: WhatsApp message condition requires a valid sessionId", ErrInvalidInput)
		}
		match[whatsappSessionMatchKey] = sessionID
	}

	persistedID, _ := normalizeUUID(condition.ID)
	priority := 1000 - index
	if condition.Priority != nil {
		if *condition.Priority < 0 || int64(*condition.Priority) > 2147483647 {
			return ruleInput{}, fmt.Errorf("%w: condition priority is invalid", ErrInvalidInput)
		}
		priority = *condition.Priority
	}
	return ruleInput{
		ID:          persistedID,
		MatchType:   matchType,
		MatchValue:  strings.Join(values, ","),
		Match:       match,
		Priority:    priority,
		PrioritySet: condition.Priority != nil,
		IsActive:    true,
	}, nil
}

func normalizeRuleInput(input RuleInput, index int) (ruleInput, error) {
	matchType := trimMax(input.MatchType, 80)
	if matchType == "" {
		return ruleInput{}, fmt.Errorf("%w: matchType is required", ErrInvalidInput)
	}

	// Do not truncate persisted snapshots. New or changed matchers are bounded
	// after reconciliation proves whether their persisted semantics changed.
	matchValue := input.MatchValue
	isActive := true
	if input.IsActive != nil {
		isActive = *input.IsActive
	}
	priority := 1000 - index
	if input.Priority != nil {
		priority = *input.Priority
	}
	if priority < 0 || priority > 2147483647 {
		return ruleInput{}, fmt.Errorf("%w: rule priority is invalid", ErrInvalidInput)
	}

	match := normalizeObject(input.Match)
	if len(match) == 0 && matchValue != "" && input.ID == "" {
		match = buildRuleMatch(matchType, newRuleMatcherValues(matchType, matchValue))
	}
	if matchType == whatsappMessageContainsConditionType && matchValue != "" {
		sessionID, ok := whatsappSessionIDFromMatch(match)
		if !ok {
			return ruleInput{}, fmt.Errorf("%w: WhatsApp message rule requires a valid whatsapp_session_id", ErrInvalidInput)
		}
		match["message_contains"] = matchValue
		match[whatsappSessionMatchKey] = sessionID
	}

	persistedID, _ := normalizeUUID(input.ID)
	return ruleInput{
		ID:          persistedID,
		MatchType:   matchType,
		MatchValue:  matchValue,
		Match:       match,
		Priority:    priority,
		PrioritySet: input.Priority != nil,
		IsActive:    isActive,
		IsActiveSet: input.IsActive != nil,
	}, nil
}

func normalizeMemberInputs(members []MemberInput) ([]memberInput, error) {
	out := make([]memberInput, 0, len(members))
	for _, member := range members {
		weight := 1
		if member.Weight != nil {
			if *member.Weight < 1 || *member.Weight > 1000 {
				return nil, fmt.Errorf("%w: member weight must be between 1 and 1000", ErrInvalidInput)
			}
			weight = *member.Weight
		}

		memberType := strings.TrimSpace(member.Type)
		entityID := strings.TrimSpace(member.EntityID)
		if memberType == "" {
			if member.UserID != "" {
				memberType = "user"
				entityID = member.UserID
			} else if member.TeamID != "" {
				memberType = "team"
				entityID = member.TeamID
			} else {
				memberType = "user"
			}
		}
		if entityID == "" {
			if memberType == "team" {
				entityID = member.TeamID
			} else {
				entityID = member.UserID
			}
		}

		entityID, ok := normalizeUUID(entityID)
		if !ok {
			return nil, fmt.Errorf("%w: member entity id is invalid", ErrInvalidInput)
		}

		persistedID := ""
		if strings.TrimSpace(member.ID) != "" {
			var valid bool
			persistedID, valid = normalizeUUID(member.ID)
			if !valid {
				return nil, fmt.Errorf("%w: member id is invalid", ErrInvalidInput)
			}
		}

		item := memberInput{
			IsActive:  member.IsActive,
			ID:        persistedID,
			Type:      memberType,
			EntityID:  entityID,
			Weight:    weight,
			WeightSet: member.Weight != nil,
		}
		switch memberType {
		case "user":
			item.UserID = &entityID
			if strings.TrimSpace(member.TeamID) != "" {
				teamID, valid := normalizeUUID(member.TeamID)
				if !valid {
					return nil, fmt.Errorf("%w: member team id is invalid", ErrInvalidInput)
				}
				item.TeamID = &teamID
			}
		case "team":
			item.TeamID = &entityID
		default:
			return nil, fmt.Errorf("%w: member type is invalid", ErrInvalidInput)
		}

		out = append(out, item)
	}

	return out, nil
}

func buildRuleMatch(matchType string, values []string) map[string]any {
	switch canonicalRuleMatchType(matchType) {
	case "source":
		return map[string]any{"source": values}
	case "webhook":
		return map[string]any{"webhook_id": values}
	case "whatsapp_session":
		return map[string]any{"whatsapp_session_id": values}
	case "meta_form":
		return map[string]any{"meta_form_id": values}
	case "website_category":
		return map[string]any{"website_category": values}
	case portalConditionType:
		return map[string]any{"portal": values}
	case "campaign_contains":
		value := ""
		if len(values) > 0 {
			value = values[0]
		}
		return map[string]any{"campaign_name_contains": value, campaignLiteralValuesKey: values}
	case whatsappMessageContainsConditionType:
		value := ""
		if len(values) > 0 {
			value = values[0]
		}
		return map[string]any{"message_contains": value}
	case "tag":
		return map[string]any{"tag_in": values}
	case "city":
		return map[string]any{"city_in": values}
	case "interest_property":
		value := ""
		if len(values) > 0 {
			value = values[0]
		}
		return map[string]any{"interest_property_id": value}
	default:
		return map[string]any{}
	}
}

func ruleMatchValues(matchType string, matchValue string) []string {
	if matchType != whatsappMessageContainsConditionType {
		return splitValues(matchValue)
	}
	value := strings.TrimSpace(matchValue)
	if value == "" {
		return nil
	}
	return []string{value}
}

func resolveRuleMatchPatch(current map[string]any, matchType string, matchValue string, matchPatch patchObject, identityChanged bool) map[string]any {
	match := current
	if match == nil {
		match = map[string]any{}
	}
	if matchPatch.Set {
		match = matchPatch.Value
	}
	if !matchPatch.Set && identityChanged {
		rebuilt := buildRuleMatch(matchType, newRuleMatcherValues(matchType, matchValue))
		if matchType == whatsappMessageContainsConditionType {
			if sessionID, ok := whatsappSessionIDFromMatch(current); ok {
				rebuilt[whatsappSessionMatchKey] = sessionID
			}
		}
		return rebuilt
	}
	return match
}

func whatsappSessionIDFromMatch(match map[string]any) (string, bool) {
	raw, ok := match[whatsappSessionMatchKey].(string)
	if !ok {
		return "", false
	}
	return normalizeUUID(raw)
}

func normalizeStrategy(value string) string {
	value = trimMax(strings.ToLower(value), 40)
	if value == "" {
		return "simple"
	}
	if value != "simple" && value != "weighted" {
		return "simple"
	}
	return value
}

func normalizeReentryBehavior(value string) string {
	value = trimMax(value, 40)
	if value == "" {
		return "redistribute"
	}
	if value != "redistribute" && value != "keep_assignee" {
		return "redistribute"
	}
	return value
}

func normalizeQueueSettings(value map[string]any) (map[string]any, error) {
	settings := normalizeObject(value)
	settings, err := normalizeOperatingSchedule(settings)
	if err != nil {
		return nil, err
	}
	if rawTagIDs, ok := settings[autoTagIDsSettingKey]; ok {
		tagIDs, err := normalizeAutoTagIDs(rawTagIDs)
		if err != nil {
			return nil, err
		}
		settings[autoTagIDsSettingKey] = tagIDs
	}
	settings, err = normalizeManagedWhatsAppAutoReplySettings(settings)
	if err != nil {
		return nil, err
	}
	return normalizeRedistributionSettings(settings)
}

func normalizeManagedWhatsAppAutoReplySettings(value map[string]any) (map[string]any, error) {
	settings := normalizeObject(value)
	_, hasEnabled := settings[whatsAppDistributionAutoReplyEnabledKey]
	_, hasMessage := settings[whatsAppDistributionAutoReplyMessageKey]
	_, hasDelay := settings[whatsAppDistributionAutoReplyDelayKey]
	if !hasEnabled && !hasMessage && !hasDelay {
		return settings, nil
	}

	enabled := false
	if raw, exists := settings[whatsAppDistributionAutoReplyEnabledKey]; exists {
		var ok bool
		enabled, ok = raw.(bool)
		if !ok {
			return nil, fmt.Errorf("%w: %s must be a boolean", ErrInvalidInput, whatsAppDistributionAutoReplyEnabledKey)
		}
	}
	settings[whatsAppDistributionAutoReplyEnabledKey] = enabled

	if hasMessage || enabled {
		message := defaultWhatsAppDistributionAutoReply
		if raw, exists := settings[whatsAppDistributionAutoReplyMessageKey]; exists {
			value, ok := raw.(string)
			if !ok {
				return nil, fmt.Errorf("%w: %s must be a string", ErrInvalidInput, whatsAppDistributionAutoReplyMessageKey)
			}
			message = strings.TrimSpace(value)
		}
		if length := len([]rune(message)); length < 1 || length > maxWhatsAppDistributionAutoReplyLength {
			return nil, fmt.Errorf("%w: WhatsApp distribution auto reply must contain between 1 and %d characters", ErrInvalidInput, maxWhatsAppDistributionAutoReplyLength)
		}
		settings[whatsAppDistributionAutoReplyMessageKey] = message
	}

	if hasDelay || enabled {
		delay, exists := integerFromObject(settings, whatsAppDistributionAutoReplyDelayKey)
		if !exists {
			if hasDelay {
				return nil, fmt.Errorf("%w: %s must be an integer", ErrInvalidInput, whatsAppDistributionAutoReplyDelayKey)
			}
			delay = defaultWhatsAppDistributionReplyDelay
		}
		if delay < 1 || delay > maxWhatsAppDistributionReplyDelay {
			return nil, fmt.Errorf("%w: WhatsApp distribution auto reply delay must be between 1 and %d seconds", ErrInvalidInput, maxWhatsAppDistributionReplyDelay)
		}
		settings[whatsAppDistributionAutoReplyDelayKey] = delay
	}

	return settings, nil
}

func normalizeAutoTagIDs(value any) ([]string, error) {
	var rawValues []any
	switch typed := value.(type) {
	case []any:
		rawValues = typed
	case []string:
		rawValues = make([]any, len(typed))
		for index := range typed {
			rawValues[index] = typed[index]
		}
	default:
		return nil, fmt.Errorf("%w: %s must be an array of UUIDs", ErrInvalidInput, autoTagIDsSettingKey)
	}

	if len(rawValues) > maxQueueAutoTagIDs {
		return nil, fmt.Errorf("%w: %s supports at most %d UUIDs", ErrInvalidInput, autoTagIDsSettingKey, maxQueueAutoTagIDs)
	}

	tagIDs := make([]string, 0, len(rawValues))
	seen := make(map[string]struct{}, len(rawValues))
	for _, rawValue := range rawValues {
		value, ok := rawValue.(string)
		if !ok {
			return nil, fmt.Errorf("%w: %s must contain only UUIDs", ErrInvalidInput, autoTagIDsSettingKey)
		}
		tagID, ok := normalizeUUID(value)
		if !ok {
			return nil, fmt.Errorf("%w: %s contains an invalid UUID", ErrInvalidInput, autoTagIDsSettingKey)
		}
		if _, exists := seen[tagID]; exists {
			continue
		}
		seen[tagID] = struct{}{}
		tagIDs = append(tagIDs, tagID)
	}
	return tagIDs, nil
}

func normalizeRedistributionSettings(value map[string]any) (map[string]any, error) {
	settings := normalizeObject(value)
	for _, field := range []struct {
		key              string
		minimum, maximum int
	}{
		{"redistribution_timeout_minutes", 1, 10080},
		{"redistribution_warning_minutes", 0, 10079},
		{"redistribution_max_attempts", 0, 1000},
	} {
		if _, exists := settings[field.key]; !exists {
			continue
		}
		number, valid := integerFromObject(settings, field.key)
		if !valid || number < field.minimum || number > field.maximum {
			return nil, fmt.Errorf("%w: %s must be an integer between %d and %d", ErrInvalidInput, field.key, field.minimum, field.maximum)
		}
	}
	enabled := boolFromObject(settings, "enable_redistribution")
	settings["enable_redistribution"] = enabled
	if !enabled {
		return settings, nil
	}

	timeout, ok := integerFromObject(settings, "redistribution_timeout_minutes")
	if !ok {
		timeout = 20
	}
	warning, ok := integerFromObject(settings, "redistribution_warning_minutes")
	if !ok {
		warning = 5
		if timeout <= 5 {
			warning = 0
		}
	}
	maxAttempts, ok := integerFromObject(settings, "redistribution_max_attempts")
	if !ok {
		maxAttempts = 10
	}

	if timeout < 1 || timeout > 10080 {
		return nil, fmt.Errorf("%w: redistribution timeout must be between 1 and 10080 minutes", ErrInvalidInput)
	}
	if _, managed := settings["operating_schedule"]; managed && timeout <= 5 && warning > 0 {
		return nil, fmt.Errorf("%w: timeouts of five minutes or less do not allow a prior warning", ErrInvalidInput)
	}
	if warning < 0 || warning >= timeout {
		return nil, fmt.Errorf("%w: redistribution warning must be lower than timeout", ErrInvalidInput)
	}
	if maxAttempts < 0 || maxAttempts > 1000 {
		return nil, fmt.Errorf("%w: redistribution attempts must be between 0 and 1000", ErrInvalidInput)
	}

	settings["redistribution_timeout_minutes"] = timeout
	settings["redistribution_warning_minutes"] = warning
	settings["redistribution_max_attempts"] = maxAttempts
	return settings, nil
}

func boolFromObject(value map[string]any, key string) bool {
	raw, ok := value[key]
	if !ok {
		return false
	}
	switch typed := raw.(type) {
	case bool:
		return typed
	case string:
		switch strings.ToLower(strings.TrimSpace(typed)) {
		case "true", "1", "yes":
			return true
		}
	}
	return false
}

func integerFromObject(value map[string]any, key string) (int, bool) {
	raw, ok := value[key]
	if !ok {
		return 0, false
	}
	switch typed := raw.(type) {
	case int:
		return typed, true
	case int32:
		return int(typed), true
	case int64:
		return int(typed), true
	case float64:
		if typed != float64(int(typed)) {
			return 0, false
		}
		return int(typed), true
	case json.Number:
		parsed, err := typed.Int64()
		return int(parsed), err == nil
	}
	return 0, false
}

func normalizeObject(value map[string]any) map[string]any {
	if value == nil {
		return map[string]any{}
	}
	return value
}

func splitValues(value string) []string {
	parts := strings.Split(value, ",")
	out := make([]string, 0, len(parts))
	for _, part := range parts {
		part = strings.TrimSpace(part)
		if part != "" {
			out = append(out, part)
		}
	}
	return out
}

func validatePatchString(field patchString, maxLength int) patchString {
	if !field.Set || field.Value == nil {
		return field
	}

	value := trimMax(*field.Value, maxLength)
	field.Value = &value
	return field
}

func trimMax(value string, maxLength int) string {
	value = strings.TrimSpace(value)
	runes := []rune(value)
	if len(runes) > maxLength {
		return string(runes[:maxLength])
	}
	return value
}

func normalizeUUID(value string) (string, bool) {
	return pgvalue.NormalizeUUID(value)
}
