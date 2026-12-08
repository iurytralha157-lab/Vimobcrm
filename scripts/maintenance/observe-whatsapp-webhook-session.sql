-- psql -X -v ON_ERROR_STOP=1 -v organization_id=<uuid> -v session_id=<uuid> -f observe-whatsapp-webhook-session.sql
-- Read-only support output for one authorized session. Values are quoted by psql.
begin transaction isolation level repeatable read read only;
set local statement_timeout = '8s';
set local lock_timeout = '1s';

with selected_session as (
  select session.id, session.organization_id, coalesce(cutover.active_epoch, 0) as active_epoch
  from public.whatsapp_sessions session
  left join private.whatsapp_webhook_session_cutovers cutover on cutover.session_id = session.id
  where session.id = :'session_id'::uuid and session.organization_id = :'organization_id'::uuid
), inbox_progress as (
  select inbox.processing_epoch, inbox.processing_lane,
    count(*) filter (where inbox.status in ('pending', 'retry', 'processing')) as backlog,
    count(*) filter (where inbox.status in ('pending', 'retry') and inbox.next_attempt_at <= now()
      and inbox.attempts < inbox.max_attempts and inbox.edge_execution_id is null) as due_before_routing,
    count(*) filter (where inbox.status in ('pending', 'retry') and inbox.next_attempt_at > now()) as delayed,
    count(*) filter (where inbox.status in ('pending', 'retry') and inbox.attempts >= inbox.max_attempts) as exhausted,
    count(*) filter (where inbox.status in ('pending', 'retry', 'processing') and inbox.edge_execution_id is not null) as edge_in_flight,
    count(*) filter (where inbox.status in ('pending', 'retry', 'processing')
      and coalesce(nullif(inbox.payload #>> '{__vimob_ingress,routing_key}', ''), '__session__') = '__session__') as session_barriers,
    extract(epoch from now() - min(inbox.created_at) filter (where inbox.status in ('pending', 'retry', 'processing')))::bigint as oldest_backlog_seconds,
    count(*) filter (where inbox.status = 'dead' and inbox.dead_lettered_at >= now() - interval '1 day') as dead_last_day
  from selected_session session
  join public.whatsapp_webhook_inbox inbox on inbox.session_id = session.id
    and inbox.organization_id = session.organization_id
  where inbox.provider = 'evolution_go'
    and (inbox.status in ('pending', 'retry', 'processing')
      or (inbox.status = 'dead' and inbox.dead_lettered_at >= now() - interval '1 day'))
  group by inbox.processing_epoch, inbox.processing_lane
)
select session.organization_id, session.id as session_id, session.active_epoch,
  progress.processing_epoch, progress.processing_lane,
  coalesce(progress.backlog, 0) as backlog,
  coalesce(progress.due_before_routing, 0) as due_before_routing,
  coalesce(progress.delayed, 0) as delayed,
  coalesce(progress.exhausted, 0) as exhausted,
  coalesce(progress.edge_in_flight, 0) as edge_in_flight,
  coalesce(progress.session_barriers, 0) as session_barriers,
  progress.oldest_backlog_seconds,
  coalesce(progress.dead_last_day, 0) as dead_last_day,
  (select count(*) from public.whatsapp_webhook_routing_outcomes outcome
    where outcome.organization_id = session.organization_id and outcome.session_id = session.id
      and outcome.completed_at >= now() - interval '1 day') as routing_outcomes_last_day
from selected_session session
left join inbox_progress progress on true
order by progress.processing_epoch, progress.processing_lane;

rollback;
