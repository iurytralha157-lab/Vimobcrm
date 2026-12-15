package stagemovement

// A rule only runs while its column, pipeline and organization are active.
// No module gates it: movement rules belong to every organization.
const activeRuleJoins = `
 join public.stages stage
   on stage.id = rule.stage_id and stage.organization_id = rule.organization_id
  and coalesce(stage.is_active, true)
 join public.pipelines pipeline
   on pipeline.id = stage.pipeline_id and pipeline.organization_id = rule.organization_id
  and coalesce(pipeline.is_active, true)
 join public.organizations organization
   on organization.id = rule.organization_id and coalesce(organization.is_active, true)`

// automationsModule is the release the "start an automation" action needs.
const automationsModule = "automations"

const automationsModuleEnabled = `exists (
   select 1 from public.organization_modules module
   where module.organization_id = rule.organization_id
     and lower(trim(module.module_name)) = 'automations' and module.is_enabled)`

const dueTimedRulesSQL = `select rule.id::text, rule.organization_id::text
 from private.stage_movement_rules rule
 where rule.is_enabled and rule.trigger_kind = 'lead_silent' and rule.next_scan_at <= $1
 order by rule.next_scan_at, rule.id
 limit $2`

// Claiming by UPDATE lets two API replicas share the scans: the second one
// finds next_scan_at already in the future and skips the rule.
const claimTimedRuleSQL = `update private.stage_movement_rules rule
 set next_scan_at = $3::timestamptz + case when rule.wait_minutes < 60 then interval '1 minute' else interval '5 minutes' end
 where rule.organization_id = $1::uuid and rule.id = $2::uuid
   and rule.is_enabled and rule.trigger_kind = 'lead_silent' and rule.next_scan_at <= $3::timestamptz
 returning rule.stage_id::text, rule.pipeline_id::text, rule.target_stage_id::text, rule.wait_minutes, rule.activated_at`

// A silence rule moves at most this many leads per hour. Turning one on in a
// column with thousands of leads would otherwise move them all in minutes, and
// every move may start a cadence, an "on enter" automation or a message flow.
const maximumSilentMovesPerRuleHour = 100

// What a silence rule already used of its hour: the leads it moved plus the
// ones still waiting in the queue.
const silentRuleHourUsageSQL = `select
 (select count(*) from private.stage_movement_log log
   where log.rule_id = $1::uuid and log.outcome = 'moved'
     and log.created_at > $2::timestamptz - interval '1 hour')
 + (select count(*) from private.stage_movement_signals signal
   where signal.organization_id = $3::uuid and signal.trigger_kind = 'lead_silent'
     and signal.source_type = 'silence' and signal.processed_at is null
     and signal.source_id like $1::text || ':%')`

// A lead is silent when it has been in the column (and the rule has been on)
// for the whole waiting time without sending a message. Each silence is one
// signal, named after the passage and the lead's last message: a new message
// starts a new silence. A refusal is retried only after six hours, so a rule
// that cannot move does not fill the log.
const enqueueSilentLeadsSQL = `insert into private.stage_movement_signals (
 organization_id, lead_id, trigger_kind, occurred_at, recorded_at, source_type, source_id
 )
 select lead.organization_id, lead.id, 'lead_silent', $3::timestamptz, $3::timestamptz, 'silence',
   $2::text || ':' || (extract(epoch from coalesce(lead.stage_entered_at, lead.created_at)) * 1000000)::bigint::text
     || ':' || coalesce((
       select last_message.id::text from public.lead_action_facts last_message
       where last_message.organization_id = lead.organization_id and last_message.lead_id = lead.id
         and last_message.is_inbound
       order by last_message.occurred_at desc, last_message.id desc limit 1), 'none')
 from public.leads lead
 join private.stage_movement_rules rule
   on rule.id = $2::uuid and rule.organization_id = lead.organization_id and rule.stage_id = lead.stage_id` + activeRuleJoins + `
 where lead.organization_id = $1::uuid and lead.stage_id = $4::uuid
   and lead.deal_status = 'open' and lead.operational_effects_suppressed = false
   and greatest(coalesce(lead.stage_entered_at, lead.created_at), $5::timestamptz)
       <= $3::timestamptz - make_interval(mins => $6::integer)
   and not exists (
     select 1 from public.lead_action_facts fact
     where fact.organization_id = lead.organization_id and fact.lead_id = lead.id
       and fact.is_inbound and fact.occurred_at > $3::timestamptz - make_interval(mins => $6::integer))
   and not exists (
     select 1 from private.stage_movement_log log
     where log.rule_id = $2::uuid and log.lead_id = lead.id
       and log.stage_entered_at = coalesce(lead.stage_entered_at, lead.created_at)
       and (log.outcome = 'moved' or log.created_at > $3::timestamptz - interval '6 hours'))
 order by lead.id
 limit $7
 on conflict do nothing`

// The same silence, for a rule of the whole pipeline: every column but the
// destination, and but the columns that have their own silence rule turned on
// (there the rule of the column is the one that counts).
const enqueueSilentPipelineLeadsSQL = `insert into private.stage_movement_signals (
 organization_id, lead_id, trigger_kind, occurred_at, recorded_at, source_type, source_id
 )
 select lead.organization_id, lead.id, 'lead_silent', $3::timestamptz, $3::timestamptz, 'silence',
   $2::text || ':' || (extract(epoch from coalesce(lead.stage_entered_at, lead.created_at)) * 1000000)::bigint::text
     || ':' || coalesce((
       select last_message.id::text from public.lead_action_facts last_message
       where last_message.organization_id = lead.organization_id and last_message.lead_id = lead.id
         and last_message.is_inbound
       order by last_message.occurred_at desc, last_message.id desc limit 1), 'none')
 from public.leads lead
 join private.stage_movement_rules rule
   on rule.id = $2::uuid and rule.organization_id = lead.organization_id
  and rule.stage_id is null and rule.pipeline_id = lead.pipeline_id
 join public.stages stage
   on stage.id = lead.stage_id and stage.organization_id = lead.organization_id
  and coalesce(stage.is_active, true)
 join public.pipelines pipeline
   on pipeline.id = lead.pipeline_id and pipeline.organization_id = lead.organization_id
  and coalesce(pipeline.is_active, true)
 join public.organizations organization
   on organization.id = lead.organization_id and coalesce(organization.is_active, true)
 where lead.organization_id = $1::uuid and lead.pipeline_id = $4::uuid
   and lead.deal_status = 'open' and lead.operational_effects_suppressed = false
   and lead.stage_id is distinct from rule.target_stage_id
   and not exists (
     select 1 from private.stage_movement_rules own
     where own.organization_id = lead.organization_id and own.stage_id = lead.stage_id
       and own.trigger_kind = 'lead_silent' and own.is_enabled)
   and greatest(coalesce(lead.stage_entered_at, lead.created_at), $5::timestamptz)
       <= $3::timestamptz - make_interval(mins => $6::integer)
   and not exists (
     select 1 from public.lead_action_facts fact
     where fact.organization_id = lead.organization_id and fact.lead_id = lead.id
       and fact.is_inbound and fact.occurred_at > $3::timestamptz - make_interval(mins => $6::integer))
   and not exists (
     select 1 from private.stage_movement_log log
     where log.rule_id = $2::uuid and log.lead_id = lead.id
       and log.stage_entered_at = coalesce(lead.stage_entered_at, lead.created_at)
       and (log.outcome = 'moved' or log.created_at > $3::timestamptz - interval '6 hours'))
 order by lead.id
 limit $7
 on conflict do nothing`

const dueSignalsSQL = `select id, organization_id::text, lead_id::text
 from private.stage_movement_signals
 where processed_at is null and next_attempt_at <= $1
 order by next_attempt_at, id
 limit $2`

// Lead first, then its signal: deleting a lead locks the lead before the
// cascade reaches its signals, so this order never waits on a deletion.
const lockSignalLeadSQL = `select lead.stage_id::text, lead.deal_status,
   coalesce(lead.stage_entered_at, lead.created_at), lead.operational_effects_suppressed, lead.pipeline_id::text
 from public.leads lead
 where lead.organization_id = $1::uuid and lead.id = $2::uuid
 for update skip locked`

const claimSignalSQL = `select trigger_kind, occurred_at, recorded_at, source_type, source_id, attempts
 from private.stage_movement_signals
 where id = $1 and organization_id = $2::uuid and lead_id = $3::uuid and processed_at is null
 for update skip locked`

// The rule that answers for the column the lead is in: the rule of the column
// or, when the column has none turned on for this trigger, the rule of the
// pipeline. The last value says which of the two it is.
const currentRuleSQL = `select rule.id::text, rule.target_stage_id::text, rule.wait_minutes, rule.lost_reason,
   rule.activated_at, rule.acting_user_id::text,
   rule.assign_user_id::text, rule.notify_target, rule.notify_user_id::text, rule.automation_id::text,
   rule.stage_id is null
 from private.stage_movement_rules rule
 join public.stages stage
   on stage.id = $2::uuid and stage.organization_id = rule.organization_id
  and coalesce(stage.is_active, true)
 join public.pipelines pipeline
   on pipeline.id = stage.pipeline_id and pipeline.organization_id = rule.organization_id
  and coalesce(pipeline.is_active, true)
 join public.organizations organization
   on organization.id = rule.organization_id and coalesce(organization.is_active, true)
 where rule.organization_id = $1::uuid and rule.trigger_kind = $3
   and rule.is_enabled and rule.activated_at is not null
   and (rule.stage_id = stage.id or (rule.stage_id is null and rule.pipeline_id = stage.pipeline_id))
 order by (rule.stage_id is not null) desc
 limit 1
 for share of rule`

// When a rule put the lead in its current column, what happened after the
// event that caused that move still counts for the rules of this column, even
// if it was recorded moments before the move itself.
const chainOriginSQL = `select trigger_occurred_at, trigger_recorded_at, trigger_source_type, trigger_source_id
 from private.stage_movement_log
 where organization_id = $1::uuid and lead_id = $2::uuid and outcome = 'moved'
   and to_stage_id = $3::uuid and result_stage_entered_at = $4::timestamptz
 order by created_at desc
 limit 1`

const stillSilentSQL = `select greatest($3::timestamptz, $4::timestamptz) <= clock_timestamp() - make_interval(mins => $5::integer)
   and not exists (
     select 1 from public.lead_action_facts fact
     where fact.organization_id = $1::uuid and fact.lead_id = $2::uuid
       and fact.is_inbound and fact.occurred_at > clock_timestamp() - make_interval(mins => $5::integer))`

const alreadyMovedSQL = `select exists (
   select 1 from private.stage_movement_log
   where rule_id = $1::uuid and lead_id = $2::uuid and stage_entered_at = $3::timestamptz and outcome = 'moved')`

// Won and lost count per marking, not per passage: reopening the lead and
// marking it again is a new event.
const alreadyAppliedToEventSQL = `select exists (
   select 1 from private.stage_movement_log
   where rule_id = $1::uuid and lead_id = $2::uuid and stage_entered_at = $3::timestamptz and outcome = 'moved'
     and trigger_source_id = $4)`

// The marking a won or lost rule answers to must still be the lead's last
// one: an older marking, evaluated late, says nothing about the lead today.
const latestStatusChangeSQL = `select fact.id::text
 from public.lead_action_facts fact
 where fact.organization_id = $1::uuid and fact.lead_id = $2::uuid
   and fact.action_type = 'status_change' and fact.source_type = 'activity'
 order by fact.created_at desc, fact.id desc
 limit 1`

// What a warning says about the lead, read after the rule moved or handed it.
const noticeFactsSQL = `select coalesce(lead.name, ''), coalesce(stage.name, ''), lead.assigned_user_id::text
 from public.leads lead left join public.stages stage on stage.id = lead.stage_id
 where lead.organization_id = $1::uuid and lead.id = $2::uuid`

// Only a person who is active in the account is warned.
const noticeRecipientSQL = `select coalesce(account.name, '')
 from public.organization_members member
 join public.users account on account.id = member.user_id and account.is_active
 where member.organization_id = $1::uuid and member.user_id = $2::uuid
   and member.is_active and member.deleted_at is null`

// Same shape as the inactivity warning of the column. dedupe_key keeps one
// warning per person and event even if the worker evaluates it twice.
const insertNoticeSQL = `insert into public.notifications (
 organization_id, user_id, title, content, body, type, channel, lead_id, target_url, metadata
 ) values ($1::uuid, $2::uuid, $3, $4, $4, 'lead_attention',
 'in_app', $5::uuid, '/crm/pipelines?lead=' || $5::text, $6::jsonb)
 on conflict do nothing`

const recentMovesSQL = `select count(*) from private.stage_movement_log
 where organization_id = $1::uuid and lead_id = $2::uuid and outcome = 'moved'
   and created_at > clock_timestamp() - interval '1 hour'`

const leadStageEnteredSQL = `select coalesce(stage_entered_at, created_at)
 from public.leads where organization_id = $1::uuid and id = $2::uuid`

const insertLogSQL = `insert into private.stage_movement_log (
 organization_id, rule_id, lead_id, trigger_kind, from_stage_id, to_stage_id, stage_entered_at,
 trigger_occurred_at, trigger_recorded_at, trigger_source_type, trigger_source_id,
 outcome, reason, result_stage_entered_at, acting_user_id, details
 ) values ($1::uuid, $2::uuid, $3::uuid, $4, $5::uuid, $6::uuid, $7::timestamptz,
 $8::timestamptz, $9::timestamptz, $10, $11, $12, $13, $14::timestamptz, $15::uuid, $16::jsonb)`

// A refusal for the same reason, in the same passage, is logged once every
// six hours: a rule that cannot move must not write a line per message.
const recentSameRefusalSQL = `select exists (
   select 1 from private.stage_movement_log
   where rule_id = $1::uuid and lead_id = $2::uuid and stage_entered_at = $3::timestamptz
     and outcome = 'skipped' and reason = $4
     and created_at > clock_timestamp() - interval '6 hours')`

// After a move commits, look for what happened since the event that caused it
// and matches a rule of the new column (the lead answered while the first move
// was being decided, for example). The triggers could not enqueue those: the
// lead was still in the previous column when they were recorded. It runs for
// the moves of the last two minutes, so an event whose own transaction
// commits a little later is still found; a signal already evaluated stays in
// the table for an hour and is never enqueued twice.
const reconcileRecentMovesSQL = `insert into private.stage_movement_signals (
 organization_id, lead_id, trigger_kind, occurred_at, recorded_at, source_type, source_id
 )
 select log.organization_id, log.lead_id, happened.kind, happened.occurred_at, happened.recorded_at,
   happened.source_type, happened.source_id
 from private.stage_movement_log log
 join public.leads lead
   on lead.id = log.lead_id and lead.organization_id = log.organization_id
  and lead.stage_id = log.to_stage_id and lead.deal_status = 'open'
  and coalesce(lead.stage_entered_at, lead.created_at) = log.result_stage_entered_at
 cross join lateral (
   select case when fact.is_inbound then 'lead_message' else 'agent_contact' end as kind,
     fact.occurred_at, fact.created_at as recorded_at, 'lead_action_fact' as source_type, fact.id::text as source_id
   from public.lead_action_facts fact
   where fact.organization_id = log.organization_id and fact.lead_id = log.lead_id
     and fact.occurred_at >= log.trigger_occurred_at - interval '5 minutes'
     and fact.created_at >= log.trigger_recorded_at
     and ((fact.is_inbound and fact.source_type = 'whatsapp_message')
       or (fact.qualifies_first_outreach and not fact.is_automated and not fact.is_inbound))
   union all
   select case event.event_type
       when 'agenda_created' then 'appointment_scheduled'
       when 'agenda_completed' then 'appointment_completed'
       when 'agenda_no_show' then 'appointment_no_show'
       else 'appointment_cancelled' end,
     coalesce(event.event_at, event.created_at), coalesce(event.created_at, event.event_at),
     'lead_timeline_event', event.id::text
   from public.lead_timeline_events event
   where event.organization_id = log.organization_id and event.lead_id = log.lead_id
     and event.event_at >= log.trigger_occurred_at - interval '5 minutes'
     and coalesce(event.created_at, event.event_at) >= log.trigger_recorded_at
     and event.event_type in ('agenda_created', 'agenda_completed', 'agenda_no_show', 'agenda_cancelled')
     and coalesce(event.metadata->>'event_type', '') in ('visit', 'meeting')
 ) happened
 join private.stage_movement_rules rule
   on rule.organization_id = log.organization_id and rule.stage_id = log.to_stage_id
  and rule.trigger_kind = happened.kind and rule.is_enabled
 where log.outcome = 'moved' and log.created_at > $1::timestamptz - interval '2 minutes'
   and not (happened.source_type = log.trigger_source_type and happened.source_id = log.trigger_source_id)
 on conflict do nothing`

// A lead marked as won or lost in one column and moved by its rule arrives in
// a column that may have its own rule for that same result ("every lead that
// lands in Lost: warn the manager"). The marking is offered once to the rule of
// the column of arrival.
const reconcileDealChainSQL = `insert into private.stage_movement_signals (
 organization_id, lead_id, trigger_kind, occurred_at, recorded_at, source_type, source_id
 )
 select log.organization_id, log.lead_id, log.trigger_kind, log.trigger_occurred_at, log.trigger_recorded_at,
   'stage_chain:' || log.to_stage_id::text, log.trigger_source_id
 from private.stage_movement_log log
 join public.leads lead
   on lead.id = log.lead_id and lead.organization_id = log.organization_id
  and lead.stage_id = log.to_stage_id
  and coalesce(lead.stage_entered_at, lead.created_at) = log.result_stage_entered_at
 join private.stage_movement_rules rule
   on rule.organization_id = log.organization_id and rule.stage_id = log.to_stage_id
  and rule.trigger_kind = log.trigger_kind and rule.is_enabled
 where log.outcome = 'moved' and log.to_stage_id is not null
   and log.trigger_kind in ('deal_won', 'deal_lost')
   and log.created_at > $1::timestamptz - interval '2 minutes'
 on conflict do nothing`

const finishSignalSQL = `update private.stage_movement_signals
 set processed_at = clock_timestamp()
 where id = $1`

const purgeSignalsSQL = `delete from private.stage_movement_signals
 where processed_at < $1::timestamptz - interval '1 hour'`

const retrySignalSQL = `update private.stage_movement_signals
 set attempts = attempts + 1, next_attempt_at = $2::timestamptz
 where id = $1`
