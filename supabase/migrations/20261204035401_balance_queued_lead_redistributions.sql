begin;
set local lock_timeout = '5s';

-- Keep each lead's visited set as the first eligibility filter. Use the
-- persistent queue cursor to choose among the remaining alternatives.
create function private.select_legacy_redistribution_candidate(
  p_organization_id uuid,p_lead_id uuid,p_round_robin_id uuid,p_current_user_id uuid,
  p_required_team_id uuid,p_now timestamptz,p_confirmed_user_id uuid
)
returns table(member_id uuid,user_id uuid,team_id uuid,team_member_id uuid,user_name text,
  slot_position bigint,slot_count bigint,recipient_position bigint,recipient_count bigint,availability_reason text)
language plpgsql security definer set search_path = '' as $function$
declare
  q public.round_robins%rowtype;
  s private.round_robin_rotation_state%rowtype;
  zone text;
  local_now timestamp without time zone;
begin
  select queue.* into q from public.round_robins queue
    where queue.organization_id=p_organization_id and queue.id=p_round_robin_id
      and coalesce(queue.is_active,true) and queue.deleted_at is null
      and not (coalesce(queue.settings,'{}'::jsonb) ? 'operating_schedule');
  if not found then return; end if;

  insert into private.round_robin_rotation_state (organization_id,lead_id,round_robin_id,visited_user_ids,last_user_id)
    values (p_organization_id,p_lead_id,p_round_robin_id,
      case when p_current_user_id is null then '{}'::uuid[] else array[p_current_user_id] end,p_current_user_id)
    on conflict do nothing;
  select state.* into s from private.round_robin_rotation_state state
    where state.organization_id=p_organization_id and state.lead_id=p_lead_id and state.round_robin_id=p_round_robin_id for update;
  if p_current_user_id is not null and not (p_current_user_id=any(s.visited_user_ids)) then
    s.visited_user_ids:=array_append(s.visited_user_ids,p_current_user_id);
    update private.round_robin_rotation_state state set visited_user_ids=s.visited_user_ids
      where state.organization_id=p_organization_id and state.lead_id=p_lead_id and state.round_robin_id=p_round_robin_id;
  end if;

  zone:=coalesce(nullif(btrim(q.settings->>'timezone'),''),
    (select nullif(btrim(attention.timezone),'') from public.organization_attention_settings attention
      where attention.organization_id=p_organization_id),'America/Sao_Paulo');
  begin local_now:=coalesce(p_now,clock_timestamp()) at time zone zone;
  exception when invalid_parameter_value then
    local_now:=coalesce(p_now,clock_timestamp()) at time zone 'America/Sao_Paulo';
  end;

  return query
  with candidates as materialized (
    select candidate.*,
      row_number() over(order by candidate.position,candidate.member_id,candidate.candidate_kind,
        candidate.candidate_created_at,candidate.user_id,candidate.team_member_id nulls last)::bigint as candidate_position,
      count(*) over()::bigint as candidate_count
    from private.round_robin_rotation_candidates(p_organization_id,p_round_robin_id,
      lower(coalesce(q.settings->>'ignore_availability','false')) in ('true','1','yes'),
      extract(dow from local_now)::integer,local_now::time,p_required_team_id) candidate
  ), alternatives as (
    select c.*,c.user_id=any(s.visited_user_ids) as visited
    from candidates c where c.user_id is distinct from p_current_user_id
      and (p_current_user_id is not null or c.user_id is distinct from s.last_user_id or c.candidate_count=1)
  ), preferred as materialized (
    select a.* from alternatives a where not a.visited or not exists(select 1 from alternatives where not visited)
  ), pool as (
    select jsonb_agg(jsonb_build_object('id',p.user_id,'position',p.position,'entry_id',p.member_id,
      'weight',1) order by p.candidate_position) as recipients from preferred p
  ), chosen as materialized (
    select case
      when pool.recipients is null then null
      when p_confirmed_user_id is null then private.pick_durable_queue_recipient(
        p_organization_id,p_round_robin_id,'redistribution',pool.recipients)
      when private.confirm_durable_queue_recipient(
        p_organization_id,p_round_robin_id,'redistribution',pool.recipients,p_confirmed_user_id) is not null
        then p_confirmed_user_id
    end as user_id
    from pool
  )
  select p.member_id,p.user_id,p.team_id,p.team_member_id,p.user_name,
    p.candidate_position,p.candidate_count,1::bigint,1::bigint,'lead_rotation'::text
  from preferred p join chosen on chosen.user_id=p.user_id;
end;
$function$;

create or replace function private.pick_round_robin_rotation_candidate(
  p_organization_id uuid,p_lead_id uuid,p_round_robin_id uuid,p_current_user_id uuid,
  p_required_team_id uuid,p_now timestamptz
)
returns table(member_id uuid,user_id uuid,team_id uuid,team_member_id uuid,user_name text,
  slot_position bigint,slot_count bigint,recipient_position bigint,recipient_count bigint,availability_reason text)
language sql security definer set search_path = '' as $function$
  select * from private.select_legacy_redistribution_candidate(
    p_organization_id,p_lead_id,p_round_robin_id,p_current_user_id,p_required_team_id,p_now,null);
$function$;

create or replace function private.record_round_robin_rotation_assignment()
returns trigger language plpgsql security definer set search_path = '' as $function$
declare
  owner_id uuid;
  assignment private.round_robin_rotation_assignment_context%rowtype;
  state private.round_robin_rotation_state%rowtype;
  expected record;
  confirmed_cursor record;
  required_team uuid;
begin
  if new.organization_id is null or new.lead_id is null or new.round_robin_id is null
    or new.assigned_user_id is null then return new; end if;
  if private.queue_runtime_is_managed(new.organization_id,new.round_robin_id)
    or not private.is_round_robin_rotation_assignment_reason(new.reason) then return new; end if;
  select lead.assigned_user_id into owner_id from public.leads lead
    where lead.organization_id=new.organization_id and lead.id=new.lead_id for no key update;
  if not found or owner_id is distinct from new.assigned_user_id then
    raise exception using errcode='40001',message='round_robin_rotation_unconfirmed_assignment';
  end if;
  if not exists(select 1 from public.round_robins queue where queue.organization_id=new.organization_id
    and queue.id=new.round_robin_id and coalesce(queue.is_active,true)) then
    raise exception using errcode='40001',message='round_robin_rotation_invalid_queue';
  end if;
  select context.* into assignment from private.round_robin_rotation_assignment_context context
    where context.organization_id=new.organization_id and context.lead_id=new.lead_id
      and context.assignment_xid=pg_current_xact_id() and context.assigned_user_id=new.assigned_user_id;
  if (assignment.previous_user_id is not null or new.reason in ('auto_redistribution','round_robin')
      or exists(select 1 from private.round_robin_rotation_state prior where prior.organization_id=new.organization_id
        and prior.lead_id=new.lead_id and prior.round_robin_id=new.round_robin_id and cardinality(prior.visited_user_ids)>0)) then
    if assignment.assignment_xid is null then
      raise exception using errcode='40001',message='round_robin_rotation_missing_transfer';
    end if;
    required_team:=case when new.reason in ('auto_redistribution','round_robin') then assignment.previous_team_id end;
    -- Confirm against current eligibility and advance only inside the same
    -- transaction as the actual owner and confirmed assignment log.
    select candidate.* into expected from private.select_legacy_redistribution_candidate(
      new.organization_id,new.lead_id,new.round_robin_id,assignment.previous_user_id,
      required_team,clock_timestamp(),new.assigned_user_id) candidate;
    if expected.user_id is null then
      raise exception using errcode='40001',message='round_robin_rotation_candidate_changed';
    end if;
  end if;
  insert into private.round_robin_rotation_state (organization_id,lead_id,round_robin_id,visited_user_ids,last_user_id,last_log_id)
    values (new.organization_id,new.lead_id,new.round_robin_id,'{}',null,null) on conflict do nothing;
  select rotation.* into state from private.round_robin_rotation_state rotation
    where rotation.organization_id=new.organization_id and rotation.lead_id=new.lead_id and rotation.round_robin_id=new.round_robin_id for update;
  if state.last_log_id=new.id then return new; end if;
  select candidate.* into confirmed_cursor from private.round_robin_rotation_candidates(
    new.organization_id,new.round_robin_id,true,0,'00:00'::time,null) candidate
    where candidate.user_id=new.assigned_user_id;
  if confirmed_cursor.user_id is null then
    raise exception using errcode='40001',message='round_robin_rotation_recipient_revoked';
  end if;
  update private.round_robin_rotation_state rotation set
    round_no=state.round_no+case when new.assigned_user_id=any(state.visited_user_ids) then 1 else 0 end,
    visited_user_ids=case when new.assigned_user_id=any(state.visited_user_ids)
      then array[new.assigned_user_id] else array_append(state.visited_user_ids,new.assigned_user_id) end,
    last_user_id=new.assigned_user_id,last_log_id=new.id,updated_at=clock_timestamp(),
    last_position=confirmed_cursor.position,last_member_id=confirmed_cursor.member_id,
    last_candidate_kind=confirmed_cursor.candidate_kind,last_candidate_created_at=confirmed_cursor.candidate_created_at
    where rotation.organization_id=new.organization_id and rotation.lead_id=new.lead_id and rotation.round_robin_id=new.round_robin_id;
  return new;
end;
$function$;

revoke all on function private.select_legacy_redistribution_candidate(uuid,uuid,uuid,uuid,uuid,timestamptz,uuid),
  private.pick_round_robin_rotation_candidate(uuid,uuid,uuid,uuid,uuid,timestamptz),
  private.record_round_robin_rotation_assignment() from public,anon,authenticated,service_role;

/* Managed calls retain their existing outreach wrapper and lead/configuration guards. */
create or replace function private.queue_runtime_step_before_outreach_review(p_org uuid,p_lead uuid,p_now timestamptz,p_force boolean default false,p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare r private.queue_lead_runtime%rowtype; l public.leads%rowtype; w jsonb; c record; qid uuid; next_round integer;
  current_available boolean; current_available_until timestamptz; settings jsonb; warning_minutes integer; timeout_minutes integer; timeout_enabled boolean; result jsonb;
begin
  select round_robin_id into qid from private.queue_lead_runtime where organization_id=p_org and lead_id=p_lead;
  if not found then return jsonb_build_object('success',false,'reason','not_found'); end if;
  perform 1 from public.round_robins where organization_id=p_org and id=qid for share skip locked;
  if not found then return jsonb_build_object('success',false,'reason','queue_busy'); end if;
  select * into l from public.leads where organization_id=p_org and id=p_lead for no key update skip locked;
  if not found then return jsonb_build_object('success',false,'reason','queue_busy'); end if;
  select * into r from private.queue_lead_runtime where organization_id=p_org and lead_id=p_lead for update;
  if r.quarantined_at is not null and p_actor is null then return jsonb_build_object('success',false,'reason','queue_protected','lead_id',p_lead); end if;
  if r.state in ('manual_protected','human_protected','closed') then return jsonb_build_object('success',false,'reason','queue_protected','lead_id',p_lead); end if;
  if coalesce(l.deal_status,'open')<>'open' then
    update private.queue_lead_runtime set state='closed',reason='deal_closed',next_action_at=null,revision=revision+1 where organization_id=p_org and lead_id=p_lead;
    return jsonb_build_object('success',false,'reason','queue_protected','lead_id',p_lead); end if;
  if private.queue_runtime_has_human_activity(p_org,p_lead,r.baseline_at) then
    update private.queue_lead_runtime set state='human_protected',reason='human_action',next_action_at=null,revision=revision+1 where organization_id=p_org and lead_id=p_lead;
    return jsonb_build_object('success',false,'reason','queue_protected','lead_id',p_lead); end if;
  w:=private.queue_window(p_org,qid,p_now);
  if not coalesce((w->>'open')::boolean,false) then return private.queue_runtime_pool(p_org,p_lead,'queue_closed',p_now,w); end if;
  -- Reconcile a closing boundary missed during worker downtime before resuming
  -- the current open window. Adjacent all-day windows have no closed gap.
  if l.assigned_user_id is not null and r.last_queue_close_at<p_now
    and not coalesce((private.queue_window(p_org,qid,r.last_queue_close_at)->>'open')::boolean,false) then
    return private.queue_runtime_pool(p_org,p_lead,'queue_closed',p_now,w); end if;
  if l.assigned_user_id is not null and r.last_member_close_at<p_now and not exists(
    select 1 from private.queue_runtime_members(p_org,qid,r.last_member_close_at)m where m.user_id=l.assigned_user_id and m.is_available) then
    return private.queue_runtime_pool(p_org,p_lead,'member_unavailable',p_now,w); end if;
  if r.state='limit_exhausted' then return jsonb_build_object('success',false,'reason','queue_limit_reached','lead_id',p_lead); end if;
  select count(*)>0,max(m.available_until) into current_available,current_available_until from private.queue_runtime_members(p_org,qid,p_now) m where m.user_id=l.assigned_user_id and m.is_available;
  select q.settings into settings from public.round_robins q where q.organization_id=p_org and q.id=qid;
  timeout_enabled:=coalesce((settings->>'enable_redistribution')::boolean,false);
  timeout_minutes:=coalesce((settings->>'redistribution_timeout_minutes')::integer,20);
  warning_minutes:=coalesce((settings->>'redistribution_warning_minutes')::integer,0);
  if l.assigned_user_id is not null and current_available and not p_force and (r.due_at>p_now or not timeout_enabled) then
    if timeout_enabled and timeout_minutes>5 and warning_minutes>0 and warning_minutes<timeout_minutes
      and r.warning_sent_at is null and r.due_at>p_now and p_now>=r.due_at-make_interval(mins=>warning_minutes) then
      insert into public.notifications(organization_id,user_id,lead_id,type,title,content,body,metadata,channel,target_url)
        values(p_org,l.assigned_user_id,p_lead,'lead_redistribution_warning','Prazo de atendimento','O prazo de atendimento está próximo.',
          'O prazo de atendimento está próximo.',private.queue_runtime_dispatch_metadata(jsonb_build_object('event_key','lead_redistribution_warning','round_robin_id',qid,
            'episode_id',r.episode_id,'revision',r.revision,'assigned_at',r.assigned_at,'due_at',r.due_at,
            'dedupe_key','queue_warning:'||r.episode_id::text||':'||r.revision::text)),'in_app','/crm/pipelines?lead='||p_lead::text);
      update private.queue_lead_runtime set warning_sent_at=p_now where organization_id=p_org and lead_id=p_lead;
    end if;
    update private.queue_lead_runtime set last_queue_close_at=(w->>'closesAt')::timestamptz,last_member_close_at=current_available_until,
      next_action_at=least(case when timeout_enabled and r.due_at>p_now then r.due_at end,(w->>'closesAt')::timestamptz,current_available_until,
      case when timeout_enabled and timeout_minutes>5 and warning_minutes>0 and r.warning_sent_at is null and p_now<r.due_at-make_interval(mins=>warning_minutes)
        then r.due_at-make_interval(mins=>warning_minutes) else p_now+interval '30 seconds' end) where organization_id=p_org and lead_id=p_lead;
    return jsonb_build_object('success',false,'reason','queue_waiting','lead_id',p_lead); end if;
  with alternatives as materialized (
    select m.*,exists(select 1 from private.queue_round_visits visit
      where visit.organization_id=p_org and visit.lead_id=p_lead and visit.episode_id=r.episode_id
        and visit.round_number=r.round_number and visit.user_id=m.user_id) as visited
    from private.queue_runtime_members(p_org,qid,p_now) m
    where m.is_available and m.user_id is distinct from r.last_user_id
  ), preferred as materialized (
    select a.* from alternatives a
      where not a.visited or not exists(select 1 from alternatives where not visited)
    union all
    -- Keep the sole-recipient exception only after a real release and a new window.
    select m.*,true from private.queue_runtime_members(p_org,qid,p_now) m
      where not exists(select 1 from alternatives) and l.assigned_user_id is null and r.released_at is not null
        and r.reason in ('queue_closed','member_unavailable','no_available_members')
        and m.is_available and m.user_id=r.last_user_id and m.window_key is distinct from r.last_window_key
  ), candidate_pool as (
    select jsonb_agg(jsonb_build_object('id',p.user_id,'position',p.position,'weight',1)
      order by p.position,p.user_id) as recipients from preferred p
  ), picked as materialized (
    select candidate_pool.recipients,private.pick_durable_queue_recipient(p_org,qid,'redistribution',candidate_pool.recipients) as user_id
    from candidate_pool
  )
  select p.*,picked.recipients into c from preferred p join picked on picked.user_id=p.user_id;
  next_round:=r.round_number+case when c.visited then 1 else 0 end;
  if c.user_id is null then
    if l.assigned_user_id is not null and current_available then
      update private.queue_lead_runtime set next_action_at=least(p_now+interval '30 seconds',(w->>'closesAt')::timestamptz,current_available_until),reason='waiting_for_alternative' where organization_id=p_org and lead_id=p_lead;
      return jsonb_build_object('success',false,'reason','queue_waiting','lead_id',p_lead);
    end if;
    return private.queue_runtime_pool(p_org,p_lead,case when l.assigned_user_id is null then r.reason else 'member_unavailable' end,p_now,w);
  end if;
  if r.max_assignments>0 and r.assignment_count>=r.max_assignments then return private.queue_runtime_pool(p_org,p_lead,'queue_limit_reached',p_now,w); end if;
  result:=private.queue_runtime_assign(p_org,p_lead,c.user_id,c.team_id,c.member_id,c.position,c.window_key,next_round,p_now,p_actor);
  if coalesce((result->>'success')::boolean,false) then
    perform private.confirm_durable_queue_recipient(p_org,qid,'redistribution',c.recipients,c.user_id);
  end if;
  return result;
end;
$function$;

commit;
