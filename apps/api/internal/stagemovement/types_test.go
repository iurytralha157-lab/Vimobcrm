package stagemovement

import (
	"errors"
	"strings"
	"testing"
)

const (
	testStage  = "00000000-0000-4000-8000-000000000001"
	testTarget = "00000000-0000-4000-8000-000000000002"
)

func boolPointer(value bool) *bool { return &value }
func intPointer(value int) *int    { return &value }

func TestRuleRequestValidateCreate(t *testing.T) {
	valid := RuleRequest{StageID: testStage, TriggerKind: TriggerAgentContact, TargetStageID: testTarget, IsEnabled: boolPointer(true)}
	input, err := valid.Validate(true)
	if err != nil || input.StageID != testStage || input.TargetStageID != testTarget || !input.Enabled || input.WaitMinutes != nil {
		t.Fatalf("valid request: %v %+v", err, input)
	}

	reason := "  Sem resposta  "
	withReason := valid
	withReason.LostReason = &reason
	if input, err = withReason.Validate(true); err != nil || input.LostReason == nil || *input.LostReason != "Sem resposta" {
		t.Fatalf("lost reason is trimmed: %v %+v", err, input)
	}
	blank := "   "
	withReason.LostReason = &blank
	if input, err = withReason.Validate(true); err != nil || input.LostReason != nil {
		t.Fatalf("blank lost reason is no reason: %v %+v", err, input)
	}

	silent := valid
	silent.TriggerKind, silent.WaitMinutes = TriggerLeadSilent, intPointer(30)
	if input, err = silent.Validate(true); err != nil || input.WaitMinutes == nil || *input.WaitMinutes != 30 {
		t.Fatalf("silence rule: %v %+v", err, input)
	}

	long := strings.Repeat("a", 301)
	revision := int64(1)
	invalidRequests := map[string]RuleRequest{
		"no action at all":          {StageID: testStage, TriggerKind: TriggerAgentContact, IsEnabled: boolPointer(true)},
		"warn nobody in particular": {StageID: testStage, TriggerKind: TriggerDealWon, NotifyTarget: NotifyUser, IsEnabled: boolPointer(true)},
		"unknown recipient kind":    {StageID: testStage, TriggerKind: TriggerDealWon, NotifyTarget: "everyone", IsEnabled: boolPointer(true)},
		"malformed automation":      {StageID: testStage, TriggerKind: TriggerDealWon, AutomationID: "not-a-uuid", IsEnabled: boolPointer(true)},
		"missing is_enabled":        {StageID: testStage, TriggerKind: TriggerAgentContact, TargetStageID: testTarget},
		"missing stage":             {TriggerKind: TriggerAgentContact, TargetStageID: testTarget, IsEnabled: boolPointer(true)},
		"unknown trigger":           {StageID: testStage, TriggerKind: "lead_smiled", TargetStageID: testTarget, IsEnabled: boolPointer(true)},
		"same column":               {StageID: testStage, TriggerKind: TriggerAgentContact, TargetStageID: testStage, IsEnabled: boolPointer(true)},
		"wait on an event trigger":  {StageID: testStage, TriggerKind: TriggerAgentContact, TargetStageID: testTarget, IsEnabled: boolPointer(true), WaitMinutes: intPointer(30)},
		"silence without wait":      {StageID: testStage, TriggerKind: TriggerLeadSilent, TargetStageID: testTarget, IsEnabled: boolPointer(true)},
		"silence below 5 minutes":   {StageID: testStage, TriggerKind: TriggerLeadSilent, TargetStageID: testTarget, IsEnabled: boolPointer(true), WaitMinutes: intPointer(4)},
		"silence above a year":      {StageID: testStage, TriggerKind: TriggerLeadSilent, TargetStageID: testTarget, IsEnabled: boolPointer(true), WaitMinutes: intPointer(MaximumWaitMinutes + 1)},
		"reason too long":           {StageID: testStage, TriggerKind: TriggerAgentContact, TargetStageID: testTarget, IsEnabled: boolPointer(true), LostReason: &long},
		"revision on create":        {StageID: testStage, TriggerKind: TriggerAgentContact, TargetStageID: testTarget, IsEnabled: boolPointer(true), ExpectedRevision: &revision},
	}
	for name, request := range invalidRequests {
		if _, err := request.Validate(true); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("%s: err = %v", name, err)
		}
	}
}

func TestRuleRequestValidateUpdate(t *testing.T) {
	revision := int64(3)
	input, err := RuleRequest{TargetStageID: testTarget, IsEnabled: boolPointer(false), ExpectedRevision: &revision}.Validate(false)
	if err != nil || input.ExpectedRevision != 3 || input.Enabled {
		t.Fatalf("valid update: %v %+v", err, input)
	}
	zero := int64(0)
	invalidRequests := map[string]RuleRequest{
		"missing revision": {TargetStageID: testTarget, IsEnabled: boolPointer(true)},
		"zero revision":    {TargetStageID: testTarget, IsEnabled: boolPointer(true), ExpectedRevision: &zero},
		"changes stage":    {StageID: testStage, TargetStageID: testTarget, IsEnabled: boolPointer(true), ExpectedRevision: &revision},
		"changes trigger":  {TriggerKind: TriggerLeadMessage, TargetStageID: testTarget, IsEnabled: boolPointer(true), ExpectedRevision: &revision},
	}
	for name, request := range invalidRequests {
		if _, err := request.Validate(false); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("%s: err = %v", name, err)
		}
	}
}

func TestApplyWaitFollowsTheTrigger(t *testing.T) {
	silent := ruleInput{TriggerKind: TriggerLeadSilent}
	if err := silent.applyWait(intPointer(MinimumWaitMinutes)); err != nil || *silent.WaitMinutes != MinimumWaitMinutes {
		t.Fatalf("minimum wait: %v", err)
	}
	if err := silent.applyWait(nil); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("silence needs a wait: %v", err)
	}
	event := ruleInput{TriggerKind: TriggerLeadMessage}
	if err := event.applyWait(intPointer(10)); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("event rules take no wait: %v", err)
	}
	if err := event.applyWait(nil); err != nil || event.WaitMinutes != nil {
		t.Fatalf("event rule without wait: %v", err)
	}
}

func TestValidateStages(t *testing.T) {
	open := stageFacts{PipelineID: "p", IsActive: true}
	lost := stageFacts{PipelineID: "p", IsActive: true, IsLost: true}
	won := stageFacts{PipelineID: "p", IsActive: true, IsWon: true}
	reason := "Sem resposta"

	input := ruleInput{TriggerKind: TriggerAgentContact, LostReason: &reason}
	if err := validateStages(open, &open, &input); err != nil || input.LostReason != nil {
		t.Fatalf("a reason is kept only for a Lost destination: %v %+v", err, input)
	}
	input = ruleInput{TriggerKind: TriggerAgentContact, LostReason: &reason}
	if err := validateStages(open, &lost, &input); err != nil || input.LostReason == nil {
		t.Fatalf("Lost destination with a reason: %v", err)
	}
	input = ruleInput{TriggerKind: TriggerLeadMessage, LostReason: &reason}
	if err := validateStages(open, nil, &input); err != nil || input.LostReason != nil {
		t.Fatalf("a rule that does not move keeps no loss reason: %v %+v", err, input)
	}
	// A closed lead is put in its place; its result never changes.
	for name, tc := range map[string]struct {
		kind           string
		source, target *stageFacts
	}{
		"won on the card goes to the Won column":   {TriggerDealWon, &open, &won},
		"lost on the card goes to the Lost column": {TriggerDealLost, &open, &lost},
		"a lost lead may wait in another column":   {TriggerDealLost, &open, &open},
		"the Lost column may warn without moving":  {TriggerDealLost, &lost, nil},
		"the Won column may start an automation":   {TriggerDealWon, &won, nil},
	} {
		input := ruleInput{TriggerKind: tc.kind, LostReason: &reason}
		if err := validateStages(*tc.source, tc.target, &input); err != nil || input.LostReason != nil {
			t.Fatalf("%s: %v %+v", name, err, input)
		}
	}
	refused := map[string]struct {
		kind           string
		source, target *stageFacts
	}{
		"lost without reason":                  {TriggerAgentContact, &open, &lost},
		"won destination":                      {TriggerAgentContact, &open, &won},
		"archived target":                      {TriggerAgentContact, &open, &stageFacts{PipelineID: "p"}},
		"other pipeline":                       {TriggerAgentContact, &open, &stageFacts{PipelineID: "q", IsActive: true}},
		"archived source":                      {TriggerAgentContact, &stageFacts{PipelineID: "p"}, &open},
		"won source with an ordinary trigger":  {TriggerAgentContact, &won, nil},
		"lost source with an ordinary trigger": {TriggerLeadSilent, &lost, nil},
		"leaving the Won column reopens":       {TriggerDealWon, &won, &open},
		"leaving the Lost column reopens":      {TriggerDealLost, &lost, &open},
		"a won lead in the Lost column":        {TriggerDealWon, &open, &lost},
		"a lost lead in the Won column":        {TriggerDealLost, &open, &won},
	}
	for name, tc := range refused {
		input := ruleInput{TriggerKind: tc.kind}
		if err := validateStages(*tc.source, tc.target, &input); !errors.Is(err, ErrRuleRefused) {
			t.Fatalf("%s: err = %v", name, err)
		}
	}
}

func TestRuleRequestActions(t *testing.T) {
	const person = "33333333-3333-4333-8333-333333333333"
	base := RuleRequest{StageID: testStage, TriggerKind: TriggerDealLost, IsEnabled: boolPointer(true)}

	warnAssignee := base
	warnAssignee.NotifyTarget, warnAssignee.NotifyUserID = NotifyAssignee, person
	input, err := warnAssignee.Validate(true)
	if err != nil || input.NotifyTarget != NotifyAssignee || input.NotifyUserID != "" || input.TargetStageID != "" {
		t.Fatalf("warning the assignee needs no person: %v %+v", err, input)
	}
	everything := base
	everything.TargetStageID, everything.AssignUserID, everything.AutomationID = testTarget, person, person
	everything.NotifyTarget, everything.NotifyUserID = NotifyUser, person
	input, err = everything.Validate(true)
	if err != nil || input.TargetStageID != testTarget || input.AssignUserID != person || input.AutomationID != person ||
		input.NotifyTarget != NotifyUser || input.NotifyUserID != person {
		t.Fatalf("all actions together: %v %+v", err, input)
	}
	// A person without the "warn" choice is not kept.
	stray := base
	stray.AssignUserID, stray.NotifyUserID = person, person
	if input, err = stray.Validate(true); err != nil || input.NotifyTarget != "" || input.NotifyUserID != "" {
		t.Fatalf("stray recipient: %v %+v", err, input)
	}
}

func TestAITriggersNeedTheReleaseOfTheOrganization(t *testing.T) {
	// No trigger uses AI yet: every trigger of today is open to every organization.
	for _, kind := range TriggerKinds {
		if RequiresAI(kind) {
			t.Fatalf("%s is gated by the AI release", kind)
		}
		if err := aiReleaseProblem(kind, true, false); err != nil {
			t.Fatalf("%s refused without the AI release: %v", kind, err)
		}
	}
	// A trigger listed as AI can only be turned on with the release.
	const kind = "synthetic_ai_trigger"
	aiTriggers[kind] = true
	defer delete(aiTriggers, kind)
	if err := aiReleaseProblem(kind, true, false); !errors.Is(err, ErrRuleRefused) {
		t.Fatalf("turned on without the release: %v", err)
	}
	if err := aiReleaseProblem(kind, true, true); err != nil {
		t.Fatalf("refused with the release: %v", err)
	}
	if err := aiReleaseProblem(kind, false, false); err != nil {
		t.Fatalf("could not be turned off: %v", err)
	}
}

func TestRuleOfTheWholePipeline(t *testing.T) {
	const pipeline = "7c1f0e52-5d0e-4a55-9a36-2f0f4f1f6a10"
	on := boolPointer(true)
	wait := 3 * 24 * 60
	valid := map[string]RuleRequest{
		"visit scheduled anywhere":  {PipelineID: pipeline, TriggerKind: TriggerAppointmentScheduled, TargetStageID: testTarget, IsEnabled: on},
		"silence anywhere":          {PipelineID: pipeline, TriggerKind: TriggerLeadSilent, TargetStageID: testTarget, WaitMinutes: &wait, IsEnabled: on},
		"lost anywhere, only warns": {PipelineID: pipeline, TriggerKind: TriggerDealLost, NotifyTarget: NotifyAssignee, IsEnabled: on},
	}
	for name, request := range valid {
		input, err := request.Validate(true)
		if err != nil || input.PipelineID != pipeline || input.StageID != "" {
			t.Fatalf("%s: input %+v, error %v", name, input, err)
		}
	}
	invalidRequests := map[string]RuleRequest{
		"agent contact is per column": {PipelineID: pipeline, TriggerKind: TriggerAgentContact, TargetStageID: testTarget, IsEnabled: on},
		"lead answer is per column":   {PipelineID: pipeline, TriggerKind: TriggerLeadMessage, TargetStageID: testTarget, IsEnabled: on},
		"column and pipeline at once": {StageID: testStage, PipelineID: pipeline, TriggerKind: TriggerDealWon, TargetStageID: testTarget, IsEnabled: on},
		"malformed pipeline":          {PipelineID: "funil", TriggerKind: TriggerDealWon, TargetStageID: testTarget, IsEnabled: on},
	}
	for name, request := range invalidRequests {
		if _, err := request.Validate(true); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("%s: error %v, want invalid input", name, err)
		}
	}
	revision := int64(1)
	if _, err := (RuleRequest{PipelineID: pipeline, TargetStageID: testTarget, IsEnabled: on, ExpectedRevision: &revision}).Validate(false); !errors.Is(err, ErrInvalidInput) {
		t.Fatalf("an existing rule changed pipeline: %v", err)
	}
	for name, values := range map[string][2]string{"neither": {"", ""}, "both": {testStage, pipeline}} {
		if _, err := ParseScope(values[0], values[1]); !errors.Is(err, ErrInvalidInput) {
			t.Fatalf("scope %s: error %v", name, err)
		}
	}
	if scope, err := ParseScope("", pipeline); err != nil || scope.PipelineID != pipeline || scope.StageID != "" {
		t.Fatalf("pipeline scope = %+v, %v", scope, err)
	}
}
