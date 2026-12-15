package leads

import (
	"errors"
	"testing"

	"github.com/vimob-crm/vimob-crm/apps/api/internal/stagemovement"
)

// pipelineRule creates an enabled rule of the whole pipeline.
func (f *stageMovementFixture) pipelineRule(t *testing.T, request stagemovement.RuleRequest) stagemovement.Rule {
	t.Helper()
	request.PipelineID = f.pipeline
	rule, err := f.ruleWith(t, request)
	if err != nil {
		t.Fatalf("pipeline rule %s: %v", request.TriggerKind, err)
	}
	if rule.PipelineID == nil || *rule.PipelineID != f.pipeline || rule.StageID != nil {
		t.Fatalf("pipeline rule saved with the wrong owner: %+v", rule)
	}
	return rule
}

// backdate pretends a silence rule was turned on some minutes ago.
func (f *stageMovementFixture) backdate(t *testing.T, ruleID string) {
	t.Helper()
	f.exec(t, `update private.stage_movement_rules set activated_at = clock_timestamp() - interval '10 minutes', next_scan_at = clock_timestamp() where id=$1`, ruleID)
}

func TestStageMovementPipelineRulesLocalPostgres(t *testing.T) {
	f := newStageMovementFixture(t)

	t.Run("a visit scheduled in any column goes to the column of the pipeline", func(t *testing.T) {
		f.pipelineRule(t, stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerAppointmentScheduled, TargetStageID: f.visit})
		fromOpen, fromQualified, meeting := f.lead(t, f.open), f.lead(t, f.qualified), f.lead(t, f.followUp)
		f.agenda(t, fromOpen, "agenda_created", "visit")
		f.agenda(t, fromQualified, "agenda_created", "visit")
		f.agenda(t, meeting, "agenda_created", "meeting")
		// A task on the agenda is not a visit nor a meeting.
		task := f.lead(t, f.open)
		f.agenda(t, task, "agenda_created", "task")
		if result := f.run(t); result.Moved != 3 {
			t.Fatalf("cycle %+v", result)
		}
		for _, id := range []string{fromOpen, fromQualified, meeting} {
			f.expectStage(t, id, f.visit, "open")
		}
		f.expectStage(t, task, f.open, "open")
		if origin := f.text(t, `select metadata->>'origin' from public.activities where lead_id=$1 and type='stage_change' order by created_at desc limit 1`, fromOpen); origin != "stage_movement_rule" {
			t.Fatalf("history origin %q", origin)
		}
	})

	t.Run("the rule of the column comes before the rule of the pipeline", func(t *testing.T) {
		f.rule(t, f.attending, stagemovement.TriggerAppointmentScheduled, f.followUp, nil, nil)
		own, other := f.lead(t, f.attending), f.lead(t, f.open)
		f.agenda(t, own, "agenda_created", "visit")
		f.agenda(t, other, "agenda_created", "visit")
		if result := f.run(t); result.Moved != 2 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, own, f.followUp, "open")
		f.expectStage(t, other, f.visit, "open")
		// The same event is one signal: the rule of the pipeline does not act
		// again on the lead the rule of the column just moved.
		if result := f.run(t); result.Moved != 0 {
			t.Fatalf("second cycle moved again: %+v", result)
		}
		f.expectStage(t, own, f.followUp, "open")
	})

	t.Run("a lead already in the destination is not moved, and the rest of the rule still applies", func(t *testing.T) {
		alreadyThere := f.lead(t, f.visit)
		f.agenda(t, alreadyThere, "agenda_created", "visit")
		if result := f.run(t); result.Moved != 0 || result.Skipped != 0 {
			t.Fatalf("a rule that only moves acted on a lead already in place: %+v", result)
		}
		if logged := f.text(t, `select count(*)::text from private.stage_movement_log where lead_id=$1`, alreadyThere); logged != "0" {
			t.Fatalf("nothing was done, yet %s log lines", logged)
		}

		lostRule := f.pipelineRule(t, stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerDealLost, TargetStageID: f.lost, NotifyTarget: stagemovement.NotifyAssignee})
		onCard, dragged := f.lead(t, f.qualified), f.lead(t, f.lost)
		f.markClosed(t, onCard, "lost")
		f.markClosed(t, dragged, "lost")
		if result := f.run(t); result.Moved != 2 {
			t.Fatalf("lost cycle %+v", result)
		}
		f.expectStage(t, onCard, f.lost, "lost")
		f.expectStage(t, dragged, f.lost, "lost")
		for id, moved := range map[string]string{onCard: "true", dragged: "false"} {
			if got := f.text(t, `select (to_stage_id is not null)::text from private.stage_movement_log where lead_id=$1 and rule_id=$2 and outcome='moved'`, id, lostRule.ID); got != moved {
				t.Fatalf("lead %s moved=%s, want %s", id, got, moved)
			}
			if notices := f.text(t, `select count(*)::text from public.notifications where lead_id=$1 and metadata->>'rule_id'=$2`, id, lostRule.ID); notices != "1" {
				t.Fatalf("lead %s: %s warnings, want 1", id, notices)
			}
		}
		if reason := f.text(t, `select coalesce(lost_reason,'') from public.leads where id=$1`, onCard); reason != "Achou caro" {
			t.Fatalf("the rule changed the reason of the loss: %q", reason)
		}
	})

	t.Run("silence in the whole pipeline skips the destination and the columns with their own rule", func(t *testing.T) {
		wait, reason := 5, "Sem resposta"
		pipelineSilence := f.pipelineRule(t, stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerLeadSilent, TargetStageID: f.followUp, WaitMinutes: &wait})
		columnSilence := f.rule(t, f.qualified, stagemovement.TriggerLeadSilent, f.lost, &wait, &reason)
		f.backdate(t, pipelineSilence.ID)
		f.backdate(t, columnSilence.ID)
		quiet, inDestination, ownRule, answered, recent := f.lead(t, f.open), f.lead(t, f.followUp), f.lead(t, f.qualified), f.lead(t, f.open), f.lead(t, f.open)
		f.exec(t, `update public.leads set stage_entered_at = clock_timestamp() - interval '8 minutes' where id in ($1,$2,$3,$4)`, quiet, inDestination, ownRule, answered)
		f.fact(t, answered, true, false)
		if result := f.run(t); result.Moved != 2 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, quiet, f.followUp, "open")
		f.expectStage(t, inDestination, f.followUp, "open")
		f.expectStage(t, ownRule, f.lost, "lost")
		f.expectStage(t, answered, f.open, "open")
		f.expectStage(t, recent, f.open, "open")
		if by := f.text(t, `select rule_id::text from private.stage_movement_log where lead_id=$1 and outcome='moved'`, ownRule); by != columnSilence.ID {
			t.Fatalf("the lead of the column with its own rule was moved by %s", by)
		}
		// Turning the rule of the column off hands its leads back to the pipeline.
		second := f.lead(t, f.qualified)
		f.exec(t, `update public.leads set stage_entered_at = clock_timestamp() - interval '8 minutes' where id=$1`, second)
		f.exec(t, `update private.stage_movement_rules set is_enabled=false where id=$1`, columnSilence.ID)
		f.exec(t, `update private.stage_movement_rules set next_scan_at = clock_timestamp() where id=$1`, pipelineSilence.ID)
		if result := f.run(t); result.Moved != 1 {
			t.Fatalf("after turning the column rule off %+v", result)
		}
		f.expectStage(t, second, f.followUp, "open")
	})

	t.Run("a silence rule moves at most its hourly limit", func(t *testing.T) {
		pipelineSilence := f.text(t, `select id::text from private.stage_movement_rules where pipeline_id=$1 and trigger_kind='lead_silent'`, f.pipeline)
		waiting := f.lead(t, f.open)
		f.exec(t, `update public.leads set stage_entered_at = clock_timestamp() - interval '8 minutes' where id=$1`, waiting)
		// The rule already used its hour: a hundred leads moved in the last minutes.
		holder := f.lead(t, f.followUp)
		f.exec(t, `insert into private.stage_movement_log(organization_id,rule_id,lead_id,trigger_kind,from_stage_id,to_stage_id,stage_entered_at,
 trigger_occurred_at,trigger_recorded_at,trigger_source_type,trigger_source_id,outcome,result_stage_entered_at,created_at)
 select $1,$2::uuid,$3,'lead_silent',$4,$5,clock_timestamp() - make_interval(secs => n),clock_timestamp(),clock_timestamp(),'silence','limit-'||n,'moved',clock_timestamp(),clock_timestamp() - interval '5 minutes'
 from generate_series(1,100) n`, f.org, pipelineSilence, holder, f.open, f.followUp)
		f.exec(t, `update private.stage_movement_rules set next_scan_at = clock_timestamp() where id=$1`, pipelineSilence)
		if result := f.run(t); result.Enqueued != 0 || result.Moved != 0 {
			t.Fatalf("the rule went over its hour: %+v", result)
		}
		f.expectStage(t, waiting, f.open, "open")
		// The hour passes: the lead that was waiting is moved.
		f.exec(t, `update private.stage_movement_log set created_at = clock_timestamp() - interval '2 hours' where trigger_source_id like 'limit-%'`)
		f.exec(t, `update private.stage_movement_rules set next_scan_at = clock_timestamp() where id=$1`, pipelineSilence)
		if result := f.run(t); result.Moved != 1 {
			t.Fatalf("after the hour %+v", result)
		}
		f.expectStage(t, waiting, f.followUp, "open")
	})

	t.Run("a pipeline rule that is off enqueues nothing", func(t *testing.T) {
		f.exec(t, `update private.stage_movement_rules set is_enabled=false where pipeline_id=$1 and trigger_kind='appointment_scheduled'`, f.pipeline)
		id := f.lead(t, f.open)
		f.agenda(t, id, "agenda_created", "visit")
		if queued := f.text(t, `select count(*)::text from private.stage_movement_signals where lead_id=$1`, id); queued != "0" {
			t.Fatalf("%s signals for a rule that is off", queued)
		}
		f.run(t)
		f.expectStage(t, id, f.open, "open")
		f.exec(t, `update private.stage_movement_rules set is_enabled=true where pipeline_id=$1 and trigger_kind='appointment_scheduled'`, f.pipeline)
	})

	t.Run("saving a pipeline rule refuses what the columns do not allow", func(t *testing.T) {
		create := func(request stagemovement.RuleRequest) error {
			request.PipelineID = f.pipeline
			_, err := f.ruleWith(t, request)
			return err
		}
		if err := create(stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerAgentContact, TargetStageID: f.attending}); !errors.Is(err, stagemovement.ErrInvalidInput) {
			t.Fatalf("agent contact in the pipeline: %v", err)
		}
		if err := create(stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerAppointmentScheduled, TargetStageID: f.qualified}); !errors.Is(err, stagemovement.ErrRuleExists) {
			t.Fatalf("second rule for the same trigger: %v", err)
		}
		if err := create(stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerAppointmentCompleted, TargetStageID: f.won}); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("won destination for a lead in progress: %v", err)
		}
		if err := create(stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerAppointmentNoShow, TargetStageID: f.lost}); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("lost destination without the reason: %v", err)
		}
		if err := create(stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerDealWon, TargetStageID: f.lost}); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("won lead to the Lost column: %v", err)
		}
		otherPipeline, foreign := pipelinePostgresID(71), pipelinePostgresID(72)
		f.exec(t, `insert into public.pipelines(id,organization_id,name) values($1,$2,'Outro funil')`, otherPipeline, f.org)
		f.exec(t, `insert into public.stages(id,organization_id,pipeline_id,name,stage_key,is_won,is_lost) values($1,$2,$3,'De outro funil','foreign',false,false)`, foreign, f.org, otherPipeline)
		if err := create(stagemovement.RuleRequest{TriggerKind: stagemovement.TriggerAppointmentCompleted, TargetStageID: foreign}); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("destination in another pipeline: %v", err)
		}
		// The pipeline sends silent leads to Follow-up. A rule in Follow-up that
		// sends them back to a column in progress would make them go round.
		wait := 5
		enabled := true
		loop, err := stagemovement.RuleRequest{StageID: f.followUp, TriggerKind: stagemovement.TriggerLeadSilent, TargetStageID: f.open, WaitMinutes: &wait, IsEnabled: &enabled}.Validate(true)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.rules.Create(f.ctx, f.manager, loop); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("loop through the pipeline rule: %v", err)
		}
		// Ending in the Lost column is not a loop.
		reason := "Sem resposta"
		if _, err := f.ruleWith(t, stagemovement.RuleRequest{StageID: f.followUp, TriggerKind: stagemovement.TriggerLeadSilent, TargetStageID: f.lost, WaitMinutes: &wait, LostReason: &reason}); err != nil {
			t.Fatalf("Follow-up → Lost after the pipeline rule: %v", err)
		}
	})

	t.Run("the pipeline lists only its own rules, its leads in progress and what its rules did", func(t *testing.T) {
		scope := stagemovement.Scope{PipelineID: f.pipeline}
		rules, err := f.rules.List(f.ctx, f.manager, scope)
		if err != nil || len(rules) != 3 {
			t.Fatalf("pipeline rules: %v %d", err, len(rules))
		}
		for _, rule := range rules {
			if rule.StageID != nil || rule.PipelineID == nil || !rule.TargetAvailable {
				t.Fatalf("not a healthy pipeline rule: %+v", rule)
			}
		}
		column, err := f.rules.List(f.ctx, f.manager, stagemovement.Scope{StageID: f.qualified})
		if err != nil || len(column) != 1 || column[0].StageID == nil || column[0].PipelineID != nil {
			t.Fatalf("column rules: %v %+v", err, column)
		}
		open, err := f.rules.OpenLeads(f.ctx, f.manager, scope)
		want := f.text(t, `select count(*)::text from public.leads where pipeline_id=$1 and deal_status='open'`, f.pipeline)
		if err != nil || f.text(t, `select $1::bigint::text`, open) != want {
			t.Fatalf("open leads %d, want %s (%v)", open, want, err)
		}
		activity, err := f.rules.ListActivity(f.ctx, f.manager, scope, 50)
		if err != nil || len(activity) == 0 {
			t.Fatalf("pipeline activity: %v %d", err, len(activity))
		}
		byColumnRule := f.text(t, `select count(*)::text from private.stage_movement_log log join private.stage_movement_rules rule on rule.id = log.rule_id where rule.stage_id is not null and log.id = any($1::uuid[])`, activityIDs(activity))
		if byColumnRule != "0" {
			t.Fatalf("%s actions of column rules in the pipeline list", byColumnRule)
		}
	})
}

func activityIDs(entries []stagemovement.ActivityEntry) []string {
	ids := make([]string, 0, len(entries))
	for _, entry := range entries {
		ids = append(ids, entry.ID)
	}
	return ids
}
