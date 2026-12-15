package leads

import (
	"context"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/stagemovement"
	"github.com/vimob-crm/vimob-crm/apps/api/internal/tenant"
)

type stageMovementFixture struct {
	*automationStageFixture
	rules                                 stagemovement.Repository
	manager                               tenant.Context
	attending, qualified, visit, followUp string
	nextLead, nextSource                  int
}

// The fixture applies the real migration, so the tables, the triggers on
// lead_action_facts and lead_timeline_events and the worker SQL are the ones
// that ship. The mover is wired exactly as the app wires it.
func newStageMovementFixture(t *testing.T) *stageMovementFixture {
	t.Helper()
	base := newAutomationStageFixture(t, "lead_action_facts", "lead_timeline_events")
	f := &stageMovementFixture{automationStageFixture: base, nextLead: 1000, nextSource: 1,
		attending: pipelinePostgresID(20), qualified: pipelinePostgresID(21), visit: pipelinePostgresID(22), followUp: pipelinePostgresID(23)}
	f.exec(t, `do $$ begin
 if not exists (select 1 from pg_roles where rolname = 'anon') then create role anon; end if;
 if not exists (select 1 from pg_roles where rolname = 'authenticated') then create role authenticated; end if;
 if not exists (select 1 from pg_roles where rolname = 'service_role') then create role service_role; end if;
 end $$;
 alter table public.leads add column if not exists operational_effects_suppressed boolean not null default false;
 alter table public.leads add primary key (id);
 alter table public.stages add primary key (id);
 alter table public.organizations add primary key (id);
 alter table public.users add primary key (id);
 alter table public.automations add primary key (id);
 do $$ begin
 if not exists (select 1 from pg_constraint where conrelid = 'public.pipelines'::regclass and contype = 'p') then
   alter table public.pipelines add primary key (id);
 end if;
 end $$;
 create function private.prepare_queue_manual_transfer(uuid,uuid,uuid,uuid) returns boolean language sql as 'select true';`)
	migration, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "supabase", "migrations", "20261215010000_stage_movement_rules.sql"))
	if err != nil {
		t.Fatal(err)
	}
	f.exec(t, string(migration))
	pipelineRules, err := os.ReadFile(filepath.Join("..", "..", "..", "..", "supabase", "migrations", "20261215140000_stage_movement_pipeline_rules.sql"))
	if err != nil {
		t.Fatal(err)
	}
	f.exec(t, string(pipelineRules))
	f.exec(t, `insert into public.stages(id,organization_id,pipeline_id,name,stage_key,is_won,is_lost) values
 ($1,$5,$6,'Atendimento','attending',false,false),($2,$5,$6,'Qualificação','qualified',false,false),
 ($3,$5,$6,'Visita','visit',false,false),($4,$5,$6,'Follow-up','follow_up',false,false)`, f.attending, f.qualified, f.visit, f.followUp, f.org, f.pipeline)
	f.rules = stagemovement.NewRepository(f.db).WithRuntime(true).
		WithMover(func(ctx context.Context, tx pgx.Tx, move stagemovement.MoveRequest) (stagemovement.MoveResult, error) {
			result, err := f.repo.MoveLeadForStageMovementRule(ctx, tx, f.resolver, StageMovementMove{
				OrganizationID: move.OrganizationID, ActorID: move.ActorID, LeadID: move.LeadID,
				FromStageID: move.FromStageID, ToStageID: move.ToStageID,
				RuleID: move.RuleID, TriggerKind: move.TriggerKind, LostReason: move.LostReason, DealStatus: move.DealStatus,
			})
			return stagemovement.MoveResult{Outcome: string(result.Outcome), AfterCommit: result.AfterCommit}, err
		}).
		WithActorCheck(func(ctx context.Context, tx pgx.Tx, organizationID, actorID string) (bool, error) {
			return f.repo.StageMovementActorAllowed(ctx, tx, f.resolver, organizationID, actorID)
		}).
		WithAssigner(func(ctx context.Context, tx pgx.Tx, assign stagemovement.AssignRequest) (stagemovement.AssignResult, error) {
			outcome, name, err := f.repo.AssignLeadForStageMovementRule(ctx, tx, f.resolver, StageMovementAssign{
				OrganizationID: assign.OrganizationID, ActorID: assign.ActorID, LeadID: assign.LeadID,
				UserID: assign.UserID, RuleID: assign.RuleID, TriggerKind: assign.TriggerKind,
			})
			return stagemovement.AssignResult{Outcome: string(outcome), UserName: name}, err
		}).
		// The automation module has its own tests; here it is a stand-in that
		// starts unless the lead is named "busy".
		WithAutomationStarter(func(ctx context.Context, tx pgx.Tx, start stagemovement.AutomationRequest) (stagemovement.AutomationResult, error) {
			var name string
			if err := tx.QueryRow(ctx, `select name from public.leads where id=$1::uuid`, start.LeadID).Scan(&name); err != nil {
				return stagemovement.AutomationResult{}, err
			}
			if name == "busy" {
				return stagemovement.AutomationResult{Outcome: "automation_already_running", AutomationName: "Synthetic flow"}, nil
			}
			return stagemovement.AutomationResult{Outcome: "started", ExecutionID: pipelinePostgresID(777), AutomationName: "Synthetic flow"}, nil
		})
	f.manager = tenant.Context{UserID: f.user, OrganizationID: f.org, MemberRole: "admin", EnabledModules: []string{"automations"}}
	return f
}

func (f *stageMovementFixture) rule(t *testing.T, stageID, trigger, targetID string, wait *int, lostReason *string) stagemovement.Rule {
	t.Helper()
	enabled := true
	input, err := stagemovement.RuleRequest{StageID: stageID, TriggerKind: trigger, TargetStageID: targetID, WaitMinutes: wait, LostReason: lostReason, IsEnabled: &enabled}.Validate(true)
	if err != nil {
		t.Fatalf("validate rule: %v", err)
	}
	rule, err := f.rules.Create(f.ctx, f.manager, input)
	if err != nil {
		t.Fatalf("create rule: %v", err)
	}
	return rule
}

// ruleWith creates a rule from the full request, for the rules that do more
// than move.
func (f *stageMovementFixture) ruleWith(t *testing.T, request stagemovement.RuleRequest) (stagemovement.Rule, error) {
	t.Helper()
	enabled := true
	request.IsEnabled = &enabled
	input, err := request.Validate(true)
	if err != nil {
		return stagemovement.Rule{}, err
	}
	return f.rules.Create(f.ctx, f.manager, input)
}

// markClosed does what the card does when the lead is marked as won or lost:
// the status changes and the activity becomes a status_change fact.
func (f *stageMovementFixture) markClosed(t *testing.T, leadID, status string) {
	t.Helper()
	f.nextSource++
	f.exec(t, `update public.leads set deal_status=$2, lost_reason=case when $2='lost' then 'Achou caro' end, updated_at=clock_timestamp() where id=$1`, leadID, status)
	f.exec(t, `insert into public.lead_action_facts(organization_id,lead_id,action_type,occurred_at,is_automated,is_inbound,
 qualifies_first_outreach,source_type,source_id,metadata,created_at)
 values($1,$2,'status_change',clock_timestamp(),false,false,false,'activity',$3,jsonb_build_object('to_status',$4::text),clock_timestamp())`,
		f.org, leadID, pipelinePostgresID(900000+f.nextSource), status)
}

func (f *stageMovementFixture) lead(t *testing.T, stageID string) string {
	t.Helper()
	f.nextLead++
	id := pipelinePostgresID(f.nextLead)
	f.exec(t, `insert into public.leads(id,organization_id,name,source,deal_status,pipeline_id,stage_id,assigned_user_id,stage_entered_at)
 values($1,$2,'Synthetic lead','manual','open',$3,$4,$5,clock_timestamp())`, id, f.org, f.pipeline, stageID, f.user)
	return id
}

// fact records what the WhatsApp and activity triggers record in production.
func (f *stageMovementFixture) fact(t *testing.T, leadID string, inbound, automated bool) {
	t.Helper()
	f.nextSource++
	action, source := "whatsapp_outbound", "whatsapp_message"
	if inbound {
		action = "whatsapp_inbound"
	}
	f.exec(t, `insert into public.lead_action_facts(organization_id,lead_id,action_type,channel,occurred_at,is_automated,is_inbound,
 qualifies_first_outreach,source_type,source_id,created_at)
 values($1,$2,$3,'whatsapp',clock_timestamp(),$4,$5,$6,$7,$8,clock_timestamp())`, f.org, leadID, action, automated, inbound, !inbound && !automated, source, pipelinePostgresID(900000+f.nextSource))
}

func (f *stageMovementFixture) agenda(t *testing.T, leadID, eventType, kind string) {
	t.Helper()
	f.exec(t, `insert into public.lead_timeline_events(organization_id,lead_id,event_type,title,metadata,created_at,event_at)
 values($1,$2,$3,'Synthetic',jsonb_build_object('event_type',$4::text),clock_timestamp(),clock_timestamp())`, f.org, leadID, eventType, kind)
}

func (f *stageMovementFixture) run(t *testing.T) stagemovement.CycleResult {
	t.Helper()
	result, err := f.rules.ProcessOnce(f.ctx)
	if err != nil {
		t.Fatalf("worker cycle: %v", err)
	}
	return result
}

func (f *stageMovementFixture) expectStage(t *testing.T, leadID, stageID, status string) {
	t.Helper()
	if gotStatus, gotStage := f.status(t, leadID); gotStage != stageID || gotStatus != status {
		t.Fatalf("lead is %s in %s, want %s in %s", gotStatus, gotStage, status, stageID)
	}
}

func (f *stageMovementFixture) text(t *testing.T, query string, args ...any) string {
	t.Helper()
	var value string
	if err := f.conn.QueryRow(f.ctx, query, args...).Scan(&value); err != nil {
		t.Fatalf("read: %v", err)
	}
	return value
}

func TestStageMovementRulesLocalPostgres(t *testing.T) {
	f := newStageMovementFixture(t)
	contactRule := f.rule(t, f.open, stagemovement.TriggerAgentContact, f.attending, nil, nil)
	f.rule(t, f.attending, stagemovement.TriggerLeadMessage, f.qualified, nil, nil)
	f.rule(t, f.qualified, stagemovement.TriggerAppointmentScheduled, f.visit, nil, nil)
	f.rule(t, f.visit, stagemovement.TriggerAppointmentNoShow, f.followUp, nil, nil)
	f.rule(t, f.visit, stagemovement.TriggerAgentContact, f.followUp, nil, nil)

	t.Run("agent contact moves the lead and records why", func(t *testing.T) {
		id := f.lead(t, f.open)
		f.fact(t, id, false, false)
		if result := f.run(t); result.Moved != 1 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, id, f.attending, "open")
		if origin := f.text(t, `select metadata->>'origin' || '/' || (metadata->>'is_automation') || '/' || (metadata->>'trigger_kind') || '/' || (metadata->>'stage_movement_rule_id')
 from public.activities where lead_id=$1 and type='stage_change' order by created_at desc limit 1`, id); origin != "stage_movement_rule/true/agent_contact/"+contactRule.ID {
			t.Fatalf("activity provenance %s", origin)
		}
		if log := f.text(t, `select outcome || '/' || trigger_kind || '/' || to_stage_id::text from private.stage_movement_log where lead_id=$1`, id); log != "moved/agent_contact/"+f.attending {
			t.Fatalf("log %s", log)
		}
		if events := f.text(t, `select count(*)::text from private.realtime_events where event_type='lead.stage_moved' and data->>'leadId'=$1`, id); events != "1" {
			t.Fatalf("realtime events %s", events)
		}
		if pending := f.text(t, `select count(*)::text from private.stage_movement_signals where lead_id=$1 and processed_at is null`, id); pending != "0" {
			t.Fatalf("signals left in the queue: %s", pending)
		}
		// The same message never moves the lead again, and nothing is pending.
		if result := f.run(t); result.Moved != 0 {
			t.Fatalf("replay cycle %+v", result)
		}
	})

	t.Run("an answer recorded before the first move still counts for the next column", func(t *testing.T) {
		id := f.lead(t, f.open)
		f.fact(t, id, false, false)
		f.fact(t, id, true, false)
		if result := f.run(t); result.Moved != 2 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, id, f.qualified, "open")
	})

	t.Run("an answer the trigger could not see is found after the move commits", func(t *testing.T) {
		id := f.lead(t, f.open)
		f.fact(t, id, false, false)
		// The answer is recorded while its trigger still sees the lead in Novo
		// (here: the trigger is off), and becomes visible only after the move.
		f.exec(t, `alter table public.lead_action_facts disable trigger zz_enqueue_stage_movement_fact_signal`)
		f.fact(t, id, true, false)
		f.exec(t, `alter table public.lead_action_facts enable trigger zz_enqueue_stage_movement_fact_signal`)
		if result := f.run(t); result.Moved != 2 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, id, f.qualified, "open")
		// Looking again at the same recent move enqueues nothing twice.
		if result := f.run(t); result.Moved != 0 || result.Enqueued != 0 {
			t.Fatalf("second look %+v", result)
		}
	})

	t.Run("agenda events walk the lead through visit and no-show", func(t *testing.T) {
		id := f.lead(t, f.qualified)
		f.agenda(t, id, "agenda_created", "call")
		f.run(t)
		f.expectStage(t, id, f.qualified, "open")
		f.agenda(t, id, "agenda_created", "visit")
		f.run(t)
		f.expectStage(t, id, f.visit, "open")
		f.agenda(t, id, "agenda_no_show", "visit")
		f.run(t)
		f.expectStage(t, id, f.followUp, "open")
	})

	t.Run("automatic messages and events from before the lead arrived do not count", func(t *testing.T) {
		automated := f.lead(t, f.open)
		f.fact(t, automated, false, true)
		// The lead answered while still in Novo, then was dragged to Atendimento.
		dragged := f.lead(t, f.open)
		f.fact(t, dragged, true, false)
		f.exec(t, `update public.leads set stage_id=$2, stage_entered_at=clock_timestamp() where id=$1`, dragged, f.attending)
		// Contacted in Novo, then dragged to Visita (which also reacts to a
		// contact) before the worker looked at the message.
		raced := f.lead(t, f.open)
		f.fact(t, raced, false, false)
		f.exec(t, `update public.leads set stage_id=$2, stage_entered_at=clock_timestamp() where id=$1`, raced, f.visit)
		if result := f.run(t); result.Moved != 0 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, automated, f.open, "open")
		f.expectStage(t, dragged, f.attending, "open")
		f.expectStage(t, raced, f.visit, "open")
	})

	t.Run("a returning lead is moved again only by something new", func(t *testing.T) {
		id := f.lead(t, f.open)
		f.fact(t, id, false, false)
		f.run(t)
		f.expectStage(t, id, f.attending, "open")
		f.exec(t, `update public.leads set stage_id=$2, stage_entered_at=clock_timestamp() where id=$1`, id, f.open)
		if result := f.run(t); result.Moved != 0 {
			t.Fatalf("moved without a new event: %+v", result)
		}
		f.expectStage(t, id, f.open, "open")
		f.fact(t, id, false, false)
		f.run(t)
		f.expectStage(t, id, f.attending, "open")
	})

	t.Run("silence moves to Lost with the reason, and an answer resets the clock", func(t *testing.T) {
		wait, reason := 5, "Sem resposta"
		silenceRule := f.rule(t, f.followUp, stagemovement.TriggerLeadSilent, f.lost, &wait, &reason)
		// Pretend the rule was turned on ten minutes ago.
		f.exec(t, `update private.stage_movement_rules set activated_at = clock_timestamp() - interval '10 minutes', next_scan_at = clock_timestamp() where id=$1`, silenceRule.ID)
		silent, answered, recent := f.lead(t, f.followUp), f.lead(t, f.followUp), f.lead(t, f.followUp)
		f.exec(t, `update public.leads set stage_entered_at = clock_timestamp() - interval '8 minutes' where id in ($1,$2)`, silent, answered)
		f.fact(t, answered, true, false)
		if result := f.run(t); result.Moved != 1 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, silent, f.lost, "lost")
		if got := f.text(t, `select lost_reason from public.leads where id=$1`, silent); got != reason {
			t.Fatalf("lost reason %q", got)
		}
		f.expectStage(t, answered, f.followUp, "open")
		f.expectStage(t, recent, f.followUp, "open")

		// The lead who answered goes quiet again: that is a new silence, even
		// though an earlier one of the same passage was already evaluated.
		f.exec(t, `insert into private.stage_movement_signals(organization_id,lead_id,trigger_kind,occurred_at,recorded_at,source_type,source_id,processed_at)
 select organization_id,id,'lead_silent',clock_timestamp(),clock_timestamp(),'silence',$2::text||':'||(extract(epoch from stage_entered_at)*1000000)::bigint::text||':none',clock_timestamp()
 from public.leads where id=$1`, answered, silenceRule.ID)
		f.exec(t, `update public.lead_action_facts set occurred_at = clock_timestamp() - interval '7 minutes' where lead_id=$1`, answered)
		f.exec(t, `update private.stage_movement_rules set next_scan_at = clock_timestamp() where id=$1`, silenceRule.ID)
		if result := f.run(t); result.Moved != 1 {
			t.Fatalf("second silence %+v", result)
		}
		f.expectStage(t, answered, f.lost, "lost")
		f.expectStage(t, recent, f.followUp, "open")
	})

	t.Run("a refusal is logged and the lead stays", func(t *testing.T) {
		id := f.lead(t, f.open)
		f.exec(t, `update public.organization_members set is_active=false where organization_id=$1 and user_id=$2`, f.org, f.user)
		f.fact(t, id, false, false)
		result := f.run(t)
		f.exec(t, `update public.organization_members set is_active=true where organization_id=$1 and user_id=$2`, f.org, f.user)
		if result.Skipped != 1 || result.Moved != 0 {
			t.Fatalf("cycle %+v", result)
		}
		f.expectStage(t, id, f.open, "open")
		if log := f.text(t, `select outcome || '/' || reason from private.stage_movement_log where lead_id=$1`, id); log != "skipped/actor_forbidden" {
			t.Fatalf("log %s", log)
		}
		// Now the manager is back. A lead that already moved six times in the
		// hour is left alone, and the refusal is written once, not per message.
		f.exec(t, `insert into private.stage_movement_log(organization_id,rule_id,lead_id,trigger_kind,from_stage_id,to_stage_id,stage_entered_at,
 trigger_occurred_at,trigger_recorded_at,trigger_source_type,trigger_source_id,outcome,result_stage_entered_at)
 select $1,$2,$3,'agent_contact',$4,$5,clock_timestamp()-interval '30 minutes',clock_timestamp()-interval '30 minutes',clock_timestamp()-interval '30 minutes','test',n::text,'moved',clock_timestamp()-interval '30 minutes'
 from generate_series(1,6) n`, f.org, contactRule.ID, id, f.open, f.attending)
		for range 2 {
			f.fact(t, id, false, false)
			f.run(t)
		}
		f.expectStage(t, id, f.open, "open")
		if refusals := f.text(t, `select string_agg(reason, ',' order by reason) from private.stage_movement_log where lead_id=$1 and outcome='skipped'`, id); refusals != "actor_forbidden,rate_limited" {
			t.Fatalf("refusals %s", refusals)
		}
	})

	t.Run("two API replicas share the queue without moving a lead twice", func(t *testing.T) {
		const leads = 40
		ids := make([]string, 0, leads)
		for range leads {
			id := f.lead(t, f.open)
			f.fact(t, id, false, false)
			ids = append(ids, id)
		}
		results := make(chan error, 2)
		for range 2 {
			go func() {
				// Each replica runs its own cycles until the queue is empty.
				for range 4 {
					if _, err := f.rules.ProcessOnce(f.ctx); err != nil {
						results <- err
						return
					}
				}
				results <- nil
			}()
		}
		for range 2 {
			if err := <-results; err != nil {
				t.Fatalf("concurrent cycle: %v", err)
			}
		}
		if moved := f.text(t, `select count(*)::text || '/' || count(distinct lead_id)::text from private.stage_movement_log where lead_id = any($1::uuid[]) and outcome='moved'`, ids); moved != "40/40" {
			t.Fatalf("moves/leads = %s", moved)
		}
		if elsewhere := f.text(t, `select count(*)::text from public.leads where id = any($1::uuid[]) and stage_id <> $2`, ids, f.attending); elsewhere != "0" {
			t.Fatalf("%s leads are not in Atendimento", elsewhere)
		}
		if activities := f.text(t, `select count(*)::text from public.activities where lead_id = any($1::uuid[]) and type='stage_change'`, ids); activities != "40" {
			t.Fatalf("stage_change activities: %s", activities)
		}
	})

	t.Run("evaluated signals are kept for an hour and then removed", func(t *testing.T) {
		id := f.lead(t, f.open)
		f.fact(t, id, false, false)
		f.run(t)
		if kept := f.text(t, `select count(*)::text from private.stage_movement_signals where lead_id=$1 and processed_at is not null`, id); kept != "1" {
			t.Fatalf("evaluated signals kept: %s", kept)
		}
		f.exec(t, `update private.stage_movement_signals set processed_at = clock_timestamp() - interval '2 hours' where lead_id=$1`, id)
		f.run(t)
		if kept := f.text(t, `select count(*)::text from private.stage_movement_signals where lead_id=$1`, id); kept != "0" {
			t.Fatalf("old signals not removed: %s", kept)
		}
	})

	t.Run("won and lost: the lead is put in its place, handed over and warned, and keeps its result", func(t *testing.T) {
		colleague := pipelinePostgresID(31)
		f.exec(t, `insert into public.users(id,organization_id,name,email,role) values($1,$2,'Ana','ana@example.test','user')`, colleague, f.org)
		f.exec(t, `insert into public.organization_members(organization_id,user_id,role) values($1,$2,'user')`, f.org, colleague)
		automation := pipelinePostgresID(41)
		f.exec(t, `insert into public.automations(id,organization_id,name,trigger_type,created_by,is_active,active_flow_version_id) values($1,$2,'Synthetic flow','manual',$3,true,$4)`, automation, f.org, f.user, pipelinePostgresID(42))

		// Lost on the card, in Qualificação: go to the Lost column, with Ana, and warn the manager.
		lostRule, err := f.ruleWith(t, stagemovement.RuleRequest{StageID: f.qualified, TriggerKind: stagemovement.TriggerDealLost,
			TargetStageID: f.lost, AssignUserID: colleague, NotifyTarget: stagemovement.NotifyUser, NotifyUserID: f.user})
		if err != nil || lostRule.AssignUserName != "Ana" || lostRule.TargetStageID == nil || !lostRule.AssignUserAvailable {
			t.Fatalf("lost rule %+v err %v", lostRule, err)
		}
		// Every lead that lands in the Lost column: warn whoever is responsible.
		if _, err := f.ruleWith(t, stagemovement.RuleRequest{StageID: f.lost, TriggerKind: stagemovement.TriggerDealLost, NotifyTarget: stagemovement.NotifyAssignee}); err != nil {
			t.Fatalf("rule of the Lost column: %v", err)
		}
		id := f.lead(t, f.qualified)
		f.markClosed(t, id, "lost")
		if result := f.run(t); result.Moved != 2 {
			t.Fatalf("lost: %+v (%s)", result, f.text(t, `select coalesce(string_agg(outcome || ':' || coalesce(reason,''), ','), 'no log') from private.stage_movement_log where lead_id=$1`, id))
		}
		f.expectStage(t, id, f.lost, "lost")
		if state := f.text(t, `select lost_reason || '/' || assigned_user_id::text from public.leads where id=$1`, id); state != "Achou caro/"+colleague {
			t.Fatalf("reason and assignee: %s", state)
		}
		if log := f.text(t, `select string_agg(coalesce(to_stage_id::text,'-') || ':' || coalesce(details->>'assigned_user_name','') || ':' || coalesce(details->'notified_names'->>0,''), ' | ' order by created_at)
 from private.stage_movement_log where lead_id=$1 and outcome='moved'`, id); log != f.lost+":Ana:Synthetic actor | -::Ana" {
			t.Fatalf("log: %s", log)
		}
		if notices := f.text(t, `select count(*)::text || '/' || count(distinct user_id)::text from public.notifications where lead_id=$1 and metadata->>'event_key'='stage_movement_rule'`, id); notices != "2/2" {
			t.Fatalf("notices: %s", notices)
		}
		if reason := f.text(t, `select reason from public.assignments_log where lead_id=$1 order by created_at desc limit 1`, id); reason != "stage_movement_rule" {
			t.Fatalf("assignment reason: %s", reason)
		}

		// Won on the card: go to the Won column and start the automation; a
		// lead that already runs it still moves, and the record says why.
		if _, err := f.ruleWith(t, stagemovement.RuleRequest{StageID: f.qualified, TriggerKind: stagemovement.TriggerDealWon, TargetStageID: f.won, AutomationID: automation}); err != nil {
			t.Fatalf("won rule: %v", err)
		}
		wonLead, busy := f.lead(t, f.qualified), f.lead(t, f.qualified)
		f.exec(t, `update public.leads set name='busy' where id=$1`, busy)
		f.markClosed(t, wonLead, "won")
		f.markClosed(t, busy, "won")
		if result := f.run(t); result.Moved != 2 {
			t.Fatalf("won: %+v", result)
		}
		f.expectStage(t, wonLead, f.won, "won")
		f.expectStage(t, busy, f.won, "won")
		if details := f.text(t, `select details->>'execution_id' || '/' || (details->'problems' is null)::text from private.stage_movement_log where lead_id=$1`, wonLead); details != pipelinePostgresID(777)+"/true" {
			t.Fatalf("started: %s", details)
		}
		if problem := f.text(t, `select details->'problems'->>0 || '/' || (details->>'execution_id' is null)::text from private.stage_movement_log where lead_id=$1`, busy); problem != "automation_already_running/true" {
			t.Fatalf("already running: %s", problem)
		}

		// Reopened and lost again in the same column: a new marking, a new warning.
		again := f.lead(t, f.lost)
		f.exec(t, `update public.leads set deal_status='lost', lost_reason='x' where id=$1`, again)
		for range 2 {
			f.markClosed(t, again, "lost")
			f.run(t)
		}
		if applied := f.text(t, `select count(*)::text from private.stage_movement_log where lead_id=$1 and outcome='moved'`, again); applied != "2" {
			t.Fatalf("one application per marking, got %s", applied)
		}
		// An old marking evaluated late says nothing about the lead today.
		stale := f.lead(t, f.lost)
		f.markClosed(t, stale, "lost")
		f.exec(t, `update public.leads set deal_status='open' where id=$1`, stale)
		if result := f.run(t); result.Moved != 0 || result.Skipped != 0 {
			t.Fatalf("reopened lead: %+v", result)
		}

		// What the columns do not allow is refused when saving.
		for name, request := range map[string]stagemovement.RuleRequest{
			"leaving the Won column":         {StageID: f.won, TriggerKind: stagemovement.TriggerDealWon, TargetStageID: f.open},
			"a won lead in the Lost column":  {StageID: f.attending, TriggerKind: stagemovement.TriggerDealWon, TargetStageID: f.lost},
			"an ordinary trigger in Lost":    {StageID: f.lost, TriggerKind: stagemovement.TriggerLeadMessage, NotifyTarget: stagemovement.NotifyAssignee},
			"a person of another account":    {StageID: f.attending, TriggerKind: stagemovement.TriggerDealLost, AssignUserID: pipelinePostgresID(98)},
			"an automation that is not here": {StageID: f.attending, TriggerKind: stagemovement.TriggerDealLost, AutomationID: pipelinePostgresID(97)},
		} {
			if _, err := f.ruleWith(t, request); !errors.Is(err, stagemovement.ErrRuleRefused) {
				t.Fatalf("%s: err = %v", name, err)
			}
		}
	})

	t.Run("a rule that only warns still needs its manager, and says when nobody could be warned", func(t *testing.T) {
		if _, err := f.ruleWith(t, stagemovement.RuleRequest{StageID: f.followUp, TriggerKind: stagemovement.TriggerLeadMessage, NotifyTarget: stagemovement.NotifyAssignee}); err != nil {
			t.Fatalf("warn rule: %v", err)
		}
		unassigned := f.lead(t, f.followUp)
		f.exec(t, `update public.leads set assigned_user_id=null where id=$1`, unassigned)
		f.fact(t, unassigned, true, false)
		if result := f.run(t); result.Moved != 0 || result.Skipped != 1 {
			t.Fatalf("nobody to warn: %+v", result)
		}
		if reason := f.text(t, `select reason from private.stage_movement_log where lead_id=$1`, unassigned); reason != "notify_no_assignee" {
			t.Fatalf("reason: %s", reason)
		}
		assigned := f.lead(t, f.followUp)
		f.fact(t, assigned, true, false)
		if result := f.run(t); result.Moved != 1 {
			t.Fatalf("warned: %+v", result)
		}
		f.expectStage(t, assigned, f.followUp, "open")
	})

	t.Run("a disabled rule enqueues nothing", func(t *testing.T) {
		disabled := false
		input, err := stagemovement.RuleRequest{TargetStageID: f.attending, IsEnabled: &disabled, ExpectedRevision: &contactRule.Revision}.Validate(false)
		if err != nil {
			t.Fatal(err)
		}
		updated, err := f.rules.Update(f.ctx, f.manager, contactRule.ID, input)
		if err != nil || updated.IsEnabled {
			t.Fatalf("disable: %v %+v", err, updated)
		}
		id := f.lead(t, f.open)
		f.fact(t, id, false, false)
		if pending := f.text(t, `select count(*)::text from private.stage_movement_signals where lead_id=$1`, id); pending != "0" {
			t.Fatalf("disabled rule enqueued %s", pending)
		}
		f.run(t)
		f.expectStage(t, id, f.open, "open")
		// Stale revision: someone else saved in the meantime.
		if _, err := f.rules.Update(f.ctx, f.manager, contactRule.ID, input); !errors.Is(err, stagemovement.ErrRuleChanged) {
			t.Fatalf("stale save: %v", err)
		}
	})

	t.Run("saving refuses loops, duplicates and closing destinations", func(t *testing.T) {
		create := func(stageID, trigger, targetID string, lostReason *string) error {
			enabled := true
			input, err := stagemovement.RuleRequest{StageID: stageID, TriggerKind: trigger, TargetStageID: targetID, LostReason: lostReason, IsEnabled: &enabled}.Validate(true)
			if err != nil {
				return err
			}
			_, err = f.rules.Create(f.ctx, f.manager, input)
			return err
		}
		if err := create(f.qualified, stagemovement.TriggerLeadMessage, f.attending, nil); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("loop: %v", err)
		}
		if err := create(f.attending, stagemovement.TriggerLeadMessage, f.visit, nil); !errors.Is(err, stagemovement.ErrRuleExists) {
			t.Fatalf("duplicate: %v", err)
		}
		if err := create(f.attending, stagemovement.TriggerAppointmentCancelled, f.won, nil); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("won destination: %v", err)
		}
		if err := create(f.attending, stagemovement.TriggerAppointmentCancelled, f.lost, nil); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("lost without reason: %v", err)
		}
		if err := create(f.lost, stagemovement.TriggerAgentContact, f.attending, nil); !errors.Is(err, stagemovement.ErrRuleRefused) {
			t.Fatalf("rule on a Lost column: %v", err)
		}
		viewer := f.manager
		viewer.MemberRole, viewer.Permissions = "user", []string{"automations_view"}
		if err := func() error {
			enabled := true
			input, _ := stagemovement.RuleRequest{StageID: f.visit, TriggerKind: stagemovement.TriggerAgentContact, TargetStageID: f.attending, IsEnabled: &enabled}.Validate(true)
			_, err := f.rules.Create(f.ctx, viewer, input)
			return err
		}(); !errors.Is(err, tenant.ErrOrganizationAccessDenied) {
			t.Fatalf("viewer saved a rule: %v", err)
		}
		rules, err := f.rules.List(f.ctx, viewer, stagemovement.Scope{StageID: f.attending})
		if err != nil || len(rules) != 1 || rules[0].MovedCount < 1 {
			t.Fatalf("list: %v %+v", err, rules)
		}
		activity, err := f.rules.ListActivity(f.ctx, viewer, stagemovement.Scope{StageID: f.open}, 50)
		if err != nil || len(activity) == 0 || activity[0].LeadName != "" {
			t.Fatalf("activity for a viewer without lead_view_all: %v %+v", err, activity)
		}
		if activity, err = f.rules.ListActivity(f.ctx, f.manager, stagemovement.Scope{StageID: f.open}, 50); err != nil || activity[0].LeadName == "" {
			t.Fatalf("activity for the manager: %v", err)
		}
	})

	t.Run("an account without the automations module still moves leads, but cannot start automations", func(t *testing.T) {
		arrival, next := pipelinePostgresID(60), pipelinePostgresID(61)
		f.exec(t, `insert into public.stages(id,organization_id,pipeline_id,name,stage_key,is_won,is_lost) values
 ($1,$3,$4,'Chegada','arrival',false,false),($2,$3,$4,'Conversa','talk',false,false)`, arrival, next, f.org, f.pipeline)
		// While the account still has the module, a rule may start an automation.
		withFlow, err := f.ruleWith(t, stagemovement.RuleRequest{StageID: next, TriggerKind: stagemovement.TriggerLeadMessage, AutomationID: pipelinePostgresID(41)})
		if err != nil || !withFlow.AutomationAvailable {
			t.Fatalf("rule with an automation: %v %+v", err, withFlow)
		}
		f.exec(t, `update public.organization_modules set is_enabled=false where organization_id=$1 and module_name='automations'`, f.org)
		defer f.exec(t, `update public.organization_modules set is_enabled=true where organization_id=$1 and module_name='automations'`, f.org)
		plain := f.manager
		plain.EnabledModules = nil

		enabled := true
		input, err := stagemovement.RuleRequest{StageID: arrival, TriggerKind: stagemovement.TriggerAgentContact, TargetStageID: next, IsEnabled: &enabled}.Validate(true)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.rules.Create(f.ctx, plain, input); err != nil {
			t.Fatalf("rule without the module: %v", err)
		}
		id := f.lead(t, arrival)
		f.fact(t, id, false, false)
		if result := f.run(t); result.Moved != 1 {
			t.Fatalf("move without the module: %+v", result)
		}
		f.expectStage(t, id, next, "open")

		// The automation of the other rule is shown as unavailable, and saving a
		// rule that starts one is refused with the reason.
		rules, err := f.rules.List(f.ctx, plain, stagemovement.Scope{StageID: next})
		if err != nil || len(rules) != 1 || rules[0].AutomationAvailable {
			t.Fatalf("list without the module: %v %+v", err, rules)
		}
		update, err := stagemovement.RuleRequest{AutomationID: pipelinePostgresID(41), IsEnabled: &enabled, ExpectedRevision: &withFlow.Revision}.Validate(false)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.rules.Update(f.ctx, plain, withFlow.ID, update); !errors.Is(err, stagemovement.ErrRuleRefused) || !strings.Contains(err.Error(), "módulo Automações") {
			t.Fatalf("automation without the module: %v", err)
		}
		// Turning that rule off is always allowed.
		disabled := false
		off, err := stagemovement.RuleRequest{AutomationID: pipelinePostgresID(41), IsEnabled: &disabled, ExpectedRevision: &withFlow.Revision}.Validate(false)
		if err != nil {
			t.Fatal(err)
		}
		if saved, err := f.rules.Update(f.ctx, plain, withFlow.ID, off); err != nil || saved.IsEnabled {
			t.Fatalf("turning the rule off: %v %+v", err, saved)
		}
	})

	t.Run("a broken queue never blocks the message itself", func(t *testing.T) {
		enabled := true
		input, err := stagemovement.RuleRequest{StageID: f.visit, TriggerKind: stagemovement.TriggerLeadMessage, TargetStageID: f.qualified, IsEnabled: &enabled}.Validate(true)
		if err != nil {
			t.Fatal(err)
		}
		if _, err := f.rules.Create(f.ctx, f.manager, input); err != nil {
			t.Fatal(err)
		}
		id := f.lead(t, f.visit)
		f.exec(t, `alter table private.stage_movement_signals rename to stage_movement_signals_broken`)
		f.fact(t, id, true, false)
		f.agenda(t, id, "agenda_created", "visit")
		f.exec(t, `alter table private.stage_movement_signals_broken rename to stage_movement_signals`)
		if facts := f.text(t, `select count(*)::text from public.lead_action_facts where lead_id=$1`, id); facts != "1" {
			t.Fatalf("the message was not recorded: %s", facts)
		}
	})
}
