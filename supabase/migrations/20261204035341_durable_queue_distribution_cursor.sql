-- Application rollback can keep this schema. Restoring the earlier SQL allocator
-- requires reseeding its sequences from the committed initial-lane turn_no first.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '2min';

create table private.queue_distribution_cursors (
  organization_id uuid not null,
  round_robin_id uuid not null references public.round_robins(id) on delete cascade,
  lane text not null,
  turn_no bigint not null default 0,
  last_id uuid,
  last_position integer,
  last_entry_id uuid,
  last_ordered_at timestamptz,
  scores jsonb not null default '{}',
  primary key (organization_id, round_robin_id, lane)
);
alter table private.queue_distribution_cursors enable row level security;
revoke all on private.queue_distribution_cursors from public, anon, authenticated, service_role;

create function private.lock_durable_queue_cursor(p_org uuid, p_queue uuid, p_lane text)
returns private.queue_distribution_cursors
language plpgsql set search_path = '' as $function$
declare
  cursor_state private.queue_distribution_cursors;
  last_ticket bigint;
  legacy_sequence regclass;
  recipient_entry uuid;
begin
  select * into cursor_state from private.queue_distribution_cursors
  where organization_id=p_org and round_robin_id=p_queue and lane=p_lane for update;
  if found then return cursor_state; end if;

  if not exists (select 1 from public.round_robins where organization_id=p_org and id=p_queue) then
    raise exception using errcode='23503', message='queue_distribution_cursor_queue_missing';
  end if;

  if p_lane='initial' then
    legacy_sequence:=pg_catalog.to_regclass(pg_catalog.format('private.%I',private.round_robin_ticket_sequence_name(p_queue)));
    if legacy_sequence is not null then
      execute pg_catalog.format('select case when is_called then last_value else last_value-1 end from %s',legacy_sequence)
        into last_ticket;
    end if;
    if last_ticket is null then
      select max(event.distribution_ticket) into last_ticket from private.lead_distribution_events event
      where event.organization_id=p_org and event.round_robin_id=p_queue;
    end if;
    select (event.result->>'member_id')::uuid,entry.position
      into cursor_state.last_id,cursor_state.last_position
    from private.lead_distribution_events event
    left join public.round_robin_members entry on entry.organization_id=p_org and entry.id=(event.result->>'member_id')::uuid
    where event.organization_id=p_org and event.round_robin_id=p_queue and event.outcome='assigned'
      and event.assigned_user_id is not null and event.result->>'member_id' is not null
      and event.distribution_ticket is not null
    order by event.distribution_ticket desc,event.created_at desc,event.id desc limit 1;
    cursor_state.last_entry_id:=cursor_state.last_id;
  elsif p_lane like 'initial_recipient:%' then
    recipient_entry:=split_part(p_lane,':',2)::uuid;
    select event.assigned_user_id,0,coalesce(tm.created_at,entry.created_at)
      into cursor_state.last_id,cursor_state.last_position,cursor_state.last_ordered_at
    from private.lead_distribution_events event
    join public.round_robin_members entry on entry.organization_id=p_org and entry.id=recipient_entry
    left join public.team_members tm on tm.organization_id=p_org and tm.team_id=entry.team_id and tm.user_id=event.assigned_user_id
    where event.organization_id=p_org and event.round_robin_id=p_queue and event.outcome='assigned'
      and event.result->>'member_id'=recipient_entry::text and event.assigned_user_id is not null
      and event.distribution_ticket is not null
    order by event.distribution_ticket desc,event.created_at desc,event.id desc limit 1;
  end if;

  insert into private.queue_distribution_cursors (
    organization_id,round_robin_id,lane,turn_no,last_id,last_position,last_entry_id,last_ordered_at
  ) values (
    p_org,p_queue,p_lane,coalesce(last_ticket,0),cursor_state.last_id,cursor_state.last_position,
    cursor_state.last_entry_id,cursor_state.last_ordered_at
  ) on conflict do nothing;

  select * into strict cursor_state from private.queue_distribution_cursors
  where organization_id=p_org and round_robin_id=p_queue and lane=p_lane for update;
  return cursor_state;
end;
$function$;

-- On each confirmed turn, add the active weights and debit their sum from the
-- winner. Equal weights use the last winner's stable place without score debt.
-- Inactive candidates earn no credit. A new member enters with zero debt.
create function private.durable_queue_choice(p_state private.queue_distribution_cursors,p_candidates jsonb)
returns table (chosen_id uuid,chosen_position integer,chosen_entry_id uuid,chosen_ordered_at timestamptz,chosen_scores jsonb)
language sql stable set search_path = '' as $function$
  with candidates as materialized (
    select (item->>'id')::uuid id, coalesce((item->>'position')::integer,ord::integer) position,
      (item->>'entry_id')::uuid entry_id, (item->>'ordered_at')::timestamptz ordered_at,
      least(1000,greatest(1,coalesce((item->>'weight')::integer,1))) weight
    from jsonb_array_elements(p_candidates) with ordinality as input(item,ord)
  ), weights as (
    select sum(weight) total, min(weight)=max(weight) equal from candidates
  ), scored as materialized (
    select candidate.*,weights.total,weights.equal,
      greatest(-weights.total,least(weights.total,coalesce((p_state.scores->>candidate.id::text)::bigint,0)))
        +candidate.weight as score
    from candidates candidate cross join weights
  ), anchor as (
    select coalesce(previous.position,p_state.last_position) position,
      coalesce(previous.entry_id,p_state.last_entry_id,'00000000-0000-0000-0000-000000000000') entry_id,
      coalesce(previous.ordered_at,p_state.last_ordered_at,'-infinity'::timestamptz) ordered_at
    from (select 1) as seed left join candidates previous on previous.id=p_state.last_id
  ), winner as (
    select candidate.* from scored candidate cross join anchor
    order by case when candidate.equal then 0 else candidate.score end desc,
      coalesce(row(candidate.position,coalesce(candidate.entry_id,'00000000-0000-0000-0000-000000000000'),
        coalesce(candidate.ordered_at,'-infinity'::timestamptz),candidate.id)
        > row(anchor.position,anchor.entry_id,anchor.ordered_at,p_state.last_id),false) desc,
      candidate.position, candidate.entry_id nulls first, candidate.ordered_at nulls first, candidate.id
    limit 1
  )
  select winner.id,winner.position,winner.entry_id,winner.ordered_at,
    case when winner.equal then '{}'::jsonb else (
      select jsonb_object_agg(scored.id,scored.score-case when scored.id=winner.id then winner.total else 0 end)
      from scored
    ) end
  from winner;
$function$;

create function private.pick_durable_queue_recipient(p_org uuid,p_queue uuid,p_lane text,p_candidates jsonb)
returns uuid language plpgsql set search_path = '' as $function$
declare
  cursor_state private.queue_distribution_cursors;
  selected_id uuid;
begin
  if coalesce(jsonb_array_length(p_candidates),0)=0 then return null; end if;
  cursor_state:=private.lock_durable_queue_cursor(p_org,p_queue,p_lane);
  select choice.chosen_id into selected_id from private.durable_queue_choice(cursor_state,p_candidates) choice;
  return selected_id;
end;
$function$;

create function private.confirm_durable_queue_recipient(p_org uuid,p_queue uuid,p_lane text,p_candidates jsonb,p_selected uuid)
returns bigint language plpgsql set search_path = '' as $function$
declare
  cursor_state private.queue_distribution_cursors;
  picked record;
  confirmed_turn bigint;
begin
  cursor_state:=private.lock_durable_queue_cursor(p_org,p_queue,p_lane);
  select * into picked from private.durable_queue_choice(cursor_state,p_candidates);
  if not found or picked.chosen_id is distinct from p_selected then
    raise exception using errcode='40001',message='durable_queue_recipient_changed';
  end if;
  update private.queue_distribution_cursors
  set turn_no=turn_no+1,last_id=picked.chosen_id,last_position=picked.chosen_position,
    last_entry_id=picked.chosen_entry_id,last_ordered_at=picked.chosen_ordered_at,scores=picked.chosen_scores
  where organization_id=p_org and round_robin_id=p_queue and lane=p_lane returning turn_no into confirmed_turn;
  return confirmed_turn;
end;
$function$;

create function private.allocate_initial_queue_recipient(p_org uuid,p_queue uuid,p_strategy text,
  p_ignore_availability boolean,p_day integer,p_time time,p_at timestamptz)
returns table (member_id uuid,user_id uuid,team_id uuid,team_member_id uuid,user_name text,
  slot_position bigint,slot_count bigint,recipient_position bigint,recipient_count bigint,availability_reason text,ticket bigint)
language plpgsql set search_path = '' as $function$
#variable_conflict use_column
declare
  eligible jsonb;
  entries jsonb;
  recipients jsonb;
  selected_entry uuid;
  selected_user uuid;
  recipient_lane text;
  managed boolean;
begin
  -- Preserve existing shared configuration locks and the worker's SKIP LOCKED
  -- order. A busy admin edit must retry instead of picking from a stale roster.
  select coalesce(q.settings ? 'operating_schedule',false) into managed from public.round_robins q
  where q.organization_id=p_org and q.id=p_queue and coalesce(q.is_active,true) and q.deleted_at is null
  for share nowait;
  if not found then return; end if;

  with available as (
    select candidate.member_id,candidate.user_id,candidate.team_id,candidate.team_member_id,candidate.user_name,
      candidate.position,candidate.candidate_created_at as ordered_at,entry.weight
    from private.round_robin_rotation_candidates(p_org,p_queue,p_ignore_availability,p_day,p_time,null) candidate
    join public.round_robin_members entry on entry.organization_id=p_org and entry.id=candidate.member_id
    where not managed
    union all
    select candidate.member_id,candidate.user_id,candidate.team_id,candidate.team_member_id,profile.name,
      candidate.position,coalesce(tm.created_at,entry.created_at),candidate.weight
    from private.queue_runtime_members(p_org,p_queue,p_at) candidate
    join public.round_robin_members entry on entry.organization_id=p_org and entry.id=candidate.member_id
    join public.users profile on profile.id=candidate.user_id
    left join public.team_members tm on tm.organization_id=p_org and tm.id=candidate.team_member_id
    where managed and candidate.is_available
      and (private.queue_window(p_org,p_queue,p_at)->>'open')::boolean
  ) select jsonb_agg(to_jsonb(available)) into eligible from available;
  if eligible is null then return; end if;

  select jsonb_agg(jsonb_build_object('id',entry.id,'entry_id',entry.id,'position',entry.position,'weight',entry.weight)
                   order by entry.position,entry.id)
    into entries
  from (
    select candidate.member_id id,candidate.position,
      max(case when lower(coalesce(p_strategy,'simple'))='weighted' then least(1000,greatest(1,candidate.weight)) else 1 end) weight
    from jsonb_to_recordset(eligible) candidate(member_id uuid,position integer,weight integer)
    group by candidate.member_id,candidate.position
  ) entry;
  selected_entry:=private.pick_durable_queue_recipient(p_org,p_queue,'initial',entries);

  select jsonb_agg(jsonb_build_object('id',candidate.user_id,'position',0,'ordered_at',candidate.ordered_at)
                   order by candidate.ordered_at,candidate.user_id)
    into recipients
  from jsonb_to_recordset(eligible) candidate(member_id uuid,user_id uuid,ordered_at timestamptz)
  where candidate.member_id=selected_entry;
  if exists(select 1 from public.round_robin_members entry
    where entry.organization_id=p_org and entry.id=selected_entry and entry.user_id is null) then
    recipient_lane:='initial_recipient:'||selected_entry::text;
    selected_user:=private.pick_durable_queue_recipient(p_org,p_queue,recipient_lane,recipients);
    perform private.confirm_durable_queue_recipient(p_org,p_queue,recipient_lane,recipients,selected_user);
  else
    selected_user:=(recipients->0->>'id')::uuid;
  end if;
  ticket:=private.confirm_durable_queue_recipient(p_org,p_queue,'initial',entries,selected_entry);

  return query
    select candidate.member_id,candidate.user_id,candidate.team_id,candidate.team_member_id,candidate.user_name,
      (select ord from jsonb_array_elements(entries) with ordinality as entry(item,ord) where (item->>'id')::uuid=selected_entry),
      (select sum((item->>'weight')::integer) from jsonb_array_elements(entries) item),
      (select ord from jsonb_array_elements(recipients) with ordinality as recipient(item,ord) where (item->>'id')::uuid=selected_user),
      jsonb_array_length(recipients)::bigint,
      case when candidate.team_member_id is null then 'no_team_schedule'
        when not managed and p_ignore_availability then 'ignore_availability' else 'available' end,
      ticket
    from jsonb_to_recordset(eligible) candidate(member_id uuid,user_id uuid,team_id uuid,team_member_id uuid,user_name text)
    where candidate.member_id=selected_entry and candidate.user_id=selected_user;
end;
$function$;

revoke all on function private.lock_durable_queue_cursor(uuid,uuid,text),
  private.durable_queue_choice(private.queue_distribution_cursors,jsonb),
  private.pick_durable_queue_recipient(uuid,uuid,text,jsonb),
  private.confirm_durable_queue_recipient(uuid,uuid,text,jsonb,uuid),
  private.allocate_initial_queue_recipient(uuid,uuid,text,boolean,integer,time,timestamptz)
from public, anon, authenticated, service_role;

do $patch_initial_distribution$
declare
  target regprocedure:=pg_catalog.to_regprocedure(
    'private.distribute_lead_legacy_before_queue_runtime(uuid,uuid,text,uuid,boolean,text,timestamptz)');
  predecessor text;
  definition text;
  old_branch text;
  boundary jsonb;
  boundary_after jsonb;
  before_body constant text:='297915a815a20df88308cdd85c39fcf8';
  hotfix_body constant text:='e3fcbf43c95d93063454b71c4513a61c';
  replacement constant text:=$replacement$
  else
    select candidate.* into v_candidate from private.allocate_initial_queue_recipient(
      p_organization_id,v_queue.id,v_queue.strategy,v_ignore_availability,
      v_current_day,v_current_time,p_now
    ) candidate;
    v_ticket:=v_candidate.ticket;
  end if;

  if v_candidate.user_id is null then$replacement$;
begin
  select pg_catalog.md5(prosrc),pg_catalog.pg_get_functiondef(oid),
    jsonb_build_array(proowner,proacl,prosecdef,proconfig,provolatile)
    into predecessor,definition,boundary
  from pg_catalog.pg_proc where oid=target and pg_catalog.pg_get_userbyid(proowner)='postgres'
    and prosecdef and 'search_path=""'=any(proconfig);
  if predecessor is null or predecessor not in (before_body,hotfix_body) then
    raise exception using errcode='55000',message='initial_distribution_predecessor_changed';
  end if;

  old_branch:=substring(definition from E'\\n  else\\n[^\\n]*(?:v_ticket := private.next_round_robin_ticket|Both picker reads use the same snapshot)[\\s\\S]*?\\n  end if;\\n\\n  if v_candidate.user_id is null then');
  if old_branch is null then
    raise exception using errcode='55000',message='initial_distribution_branch_missing';
  end if;
  definition:=replace(definition,old_branch,replacement);
  if predecessor=before_body then
    definition:=replace(definition,'  v_ticket bigint;',E'  v_ticket bigint;\n  v_algorithm_version text := ''queue_durable_smooth_v1'';');
    definition:=replace(definition,'    v_ticket := null;',E'    v_ticket := null;\n    v_algorithm_version := ''lead_queue_rotation_v1'';');
    definition:=replace(definition,'(case when v_ticket is null then ''lead_queue_rotation_v1'' else ''queue_ticket_iwrr_v1'' end)',
      'v_algorithm_version');
  else
    definition:=replace(definition,'''queue_ticket_iwrr_v1''','''queue_durable_smooth_v1''');
  end if;
  definition:=replace(definition,E'  -- Queue configuration is read without an exclusive row lock. A queue-local\n  -- sequence below reserves the assignment slot without serializing unrelated\n  -- lead writes or holding a hot lock through WAL flush at commit.',
    '  -- Candidate resolution locks the configuration and the queue''s distribution cursor.');
  execute definition;
  select jsonb_build_array(proowner,proacl,prosecdef,proconfig,provolatile) into boundary_after
  from pg_catalog.pg_proc where oid=target and strpos(prosrc,'private.allocate_initial_queue_recipient(')>0
    and strpos(prosrc,'queue_durable_smooth_v1')>0 and strpos(prosrc,'private.next_round_robin_ticket(')=0;
  if boundary_after is distinct from boundary then
    raise exception using errcode='55000',message='initial_distribution_boundary_changed';
  end if;
end;
$patch_initial_distribution$;

commit;
