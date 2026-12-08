begin;
set local lock_timeout = '5s';

alter table private.queue_runtime_configuration_rechecks add column timeout_changed_at timestamptz;
alter table private.queue_lead_runtime add column applied_timeout_change_at timestamptz;
create index queue_runtime_exhausted_configuration_scan_idx on private.queue_lead_runtime(organization_id,round_robin_id,lead_id)
  where state='limit_exhausted' and quarantined_at is null;

create or replace function private.capture_queue_runtime_configuration_change() returns trigger
language plpgsql security definer set search_path = '' as $function$
begin
  if new.settings ? 'operating_schedule' and (tg_op='INSERT' or
    (new.is_active,new.deleted_at,new.strategy,new.settings,new.rules,new.pipeline_id,new.target_pipeline_id,new.target_stage_id,new.reentry_behavior)
      is distinct from
    (old.is_active,old.deleted_at,old.strategy,old.settings,old.rules,old.pipeline_id,old.target_pipeline_id,old.target_stage_id,old.reentry_behavior)) then
    perform private.request_queue_runtime_recheck(new.organization_id,new.id);
    if tg_op='UPDATE'
      and coalesce(new.settings->>'redistribution_timeout_minutes','20') is distinct from
        coalesce(old.settings->>'redistribution_timeout_minutes','20') then
      update private.queue_runtime_configuration_rechecks set timeout_changed_at=clock_timestamp()
        where organization_id=new.organization_id and round_robin_id=new.id;
    end if;
  end if;
  return null;
end;
$function$;

create or replace function private.queue_runtime_step(p_org uuid,p_lead uuid,p_now timestamptz,p_force boolean default false,p_actor uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $function$
declare
  queue_id uuid;
  deal_status text;
  settings jsonb;
  runtime private.queue_lead_runtime%rowtype;
  timeout_edited_at timestamptz;
  allowed_assignments integer;
  new_deadline timestamptz;
  can_resume boolean;
begin
  select round_robin_id into queue_id from private.queue_lead_runtime where organization_id=p_org and lead_id=p_lead;
  if found then
    perform 1 from public.round_robins where organization_id=p_org and id=queue_id for share skip locked;
    if not found then return jsonb_build_object('success',false,'reason','queue_busy'); end if;
    select lead.deal_status into deal_status from public.leads lead
      where lead.organization_id=p_org and lead.id=p_lead for no key update skip locked;
    if not found then return jsonb_build_object('success',false,'reason','queue_busy'); end if;

    if coalesce(deal_status,'open')='open' then
      perform private.queue_runtime_fence_unverified_outreach(p_org,p_lead);
      select * into runtime from private.queue_lead_runtime
        where organization_id=p_org and lead_id=p_lead for update;
      if runtime.state in ('auto_assigned','pool_waiting','pool_ready','limit_exhausted') and runtime.quarantined_at is null then
        select q.settings,s.timeout_changed_at into settings,timeout_edited_at
          from public.round_robins q left join private.queue_runtime_configuration_rechecks s
            on s.organization_id=q.organization_id and s.round_robin_id=q.id
          where q.organization_id=p_org and q.id=queue_id;
        allowed_assignments:=least(1000,greatest(0,coalesce((settings->>'redistribution_max_attempts')::integer,10)));
        can_resume:=runtime.state='limit_exhausted' and
          (allowed_assignments=0 or runtime.assignment_count<allowed_assignments);
        new_deadline:=runtime.due_at;
        if runtime.state='auto_assigned' and runtime.assigned_at is not null and timeout_edited_at>
          greatest(runtime.assigned_at,runtime.created_at,runtime.applied_timeout_change_at) then
          new_deadline:=runtime.assigned_at+make_interval(mins=>
            least(10080,greatest(1,coalesce((settings->>'redistribution_timeout_minutes')::integer,20))));
        end if;
        if can_resume or allowed_assignments is distinct from runtime.max_assignments or new_deadline is distinct from runtime.due_at then
          update private.queue_lead_runtime
          set max_assignments=allowed_assignments,due_at=new_deadline,applied_timeout_change_at=timeout_edited_at,
            state=case when can_resume then 'pool_waiting' else runtime.state end,
            reason=case when can_resume then 'no_available_members' else runtime.reason end,
            revision=runtime.revision+case when can_resume then 1 else 0 end,
            next_action_at=case when can_resume then p_now else runtime.next_action_at end
          where organization_id=p_org and lead_id=p_lead;
        end if;
        if runtime.state='limit_exhausted' and not can_resume then
          return jsonb_build_object('success',false,'reason','queue_limit_reached','lead_id',p_lead);
        end if;
      end if;
    end if;
  end if;
  return private.queue_runtime_step_before_outreach_review(p_org,p_lead,p_now,p_force,p_actor);
end;
$function$;

create or replace function private.process_queue_runtime_configuration_rechecks(p_limit integer,p_now timestamptz) returns jsonb
language plpgsql security definer set search_path='' as $function$
declare
  request record; signal private.queue_runtime_configuration_rechecks%rowtype; item record; candidate private.queue_lead_runtime%rowtype;
  result jsonb; changed jsonb:='[]'::jsonb; change jsonb; processed integer:=0; failed integer:=0; busy integer:=0;
  scanned integer:=0; queues_scanned integer:=0; scan_limit integer; pass integer; start_queue uuid; last_queue uuid; failure_code text; allowed_assignments integer;
begin
  p_limit:=least(greatest(coalesce(p_limit,25),1),500);p_now:=coalesce(p_now,clock_timestamp());
  scan_limit:=least(greatest(p_limit*10,200),5000);
  select c.last_queue_id into start_queue from private.queue_runtime_configuration_cursor c where singleton for update;
  last_queue:=start_queue;
  for pass in 0..1 loop
    exit when processed>=p_limit or scanned>=scan_limit or queues_scanned>=scan_limit or (pass=1 and start_queue is null);
    for request in select s.organization_id,s.round_robin_id from private.queue_runtime_configuration_rechecks s
      where s.completed_epoch<s.epoch and case when pass=0 then start_queue is null or s.round_robin_id>start_queue else s.round_robin_id<=start_queue end
      order by s.round_robin_id limit scan_limit-queues_scanned
    loop
      queues_scanned:=queues_scanned+1;last_queue:=request.round_robin_id;
      -- A malformed legacy setting must stay inside the per-lead retry path
      -- instead of aborting configuration work for every queue in the batch.
      select case when coalesce(q.settings->>'redistribution_max_attempts','10') ~ '^[+-]?[0-9]{1,9}$'
        then least(1000,greatest(0,coalesce((q.settings->>'redistribution_max_attempts')::integer,10))) end into allowed_assignments
        from public.round_robins q where q.organization_id=request.organization_id and q.id=request.round_robin_id for share skip locked;
      if not found then busy:=busy+1;continue;end if;
      select s.* into signal from private.queue_runtime_configuration_rechecks s
        where s.organization_id=request.organization_id and s.round_robin_id=request.round_robin_id and s.completed_epoch<s.epoch for update skip locked;
      if not found then continue;end if;
      for item in select r.lead_id from private.queue_lead_runtime r
        where r.organization_id=signal.organization_id and r.round_robin_id=signal.round_robin_id
          and (r.state in ('auto_assigned','pool_waiting','pool_ready') or
          (r.state='limit_exhausted' and (allowed_assignments=0 or r.assignment_count<allowed_assignments))) and r.quarantined_at is null and r.last_configuration_epoch<signal.epoch
          and (signal.cursor_lead_id is null or r.lead_id>signal.cursor_lead_id)
        order by r.lead_id limit scan_limit-scanned
      loop
        scanned:=scanned+1;signal.cursor_lead_id:=item.lead_id;
        perform 1 from public.leads l where l.organization_id=signal.organization_id and l.id=item.lead_id for no key update skip locked;
        if not found then busy:=busy+1;continue;end if;
        select r.* into candidate from private.queue_lead_runtime r where r.organization_id=signal.organization_id and r.lead_id=item.lead_id
          and (r.state in ('auto_assigned','pool_waiting','pool_ready') or
          (r.state='limit_exhausted' and (allowed_assignments=0 or r.assignment_count<allowed_assignments))) and r.quarantined_at is null and r.last_configuration_epoch<signal.epoch for update skip locked;
        if not found then busy:=busy+1;continue;end if;
        begin
          if candidate.last_user_id is null and coalesce((private.queue_window(signal.organization_id,signal.round_robin_id,p_now)->>'open')::boolean,false)
            and exists(select 1 from private.queue_runtime_members(signal.organization_id,signal.round_robin_id,p_now) m where m.is_available) then
            result:=private.distribute_lead(signal.organization_id,item.lead_id,
              'queue-initial:'||candidate.episode_id::text||':'||extract(epoch from p_now)::text,signal.round_robin_id,false,'queue_runtime',p_now);
          else result:=private.queue_runtime_step(signal.organization_id,item.lead_id,p_now);end if;
          if result->>'reason'='queue_busy' then busy:=busy+1;continue;end if;
          processed:=processed+1;
          update private.queue_lead_runtime r set last_configuration_epoch=signal.epoch,retry_count=0,last_error_code=null
            where r.organization_id=signal.organization_id and r.lead_id=item.lead_id;
          if exists(select 1 from private.queue_lead_runtime r where r.organization_id=signal.organization_id and r.lead_id=item.lead_id and r.revision<>candidate.revision) then
            change:=jsonb_build_object('organizationId',signal.organization_id,'leadId',item.lead_id);
            if not changed @> jsonb_build_array(change) then changed:=changed||jsonb_build_array(change);end if;
          end if;
        exception when others then
          failure_code:=sqlstate;failed:=failed+1;processed:=processed+1;
          -- A technical failure is durably retried by the normal lane, never by an unbounded recheck loop.
          update private.queue_lead_runtime r set last_configuration_epoch=signal.epoch,retry_count=least(r.retry_count+1,5),last_error_code=failure_code,
            state=case when r.state='limit_exhausted' then 'pool_waiting' else r.state end,
            reason=case when r.state='limit_exhausted' then 'no_available_members' else r.reason end,
            max_assignments=case when r.state='limit_exhausted' then allowed_assignments else r.max_assignments end,
            quarantined_at=case when r.retry_count>=4 then p_now end,next_action_at=case when r.retry_count<4 then p_now+interval '1 minute' end
            where r.organization_id=signal.organization_id and r.lead_id=item.lead_id;
          insert into private.queue_runtime_events(organization_id,lead_id,round_robin_id,episode_id,round_number,event_type,metadata,created_at)
            select r.organization_id,r.lead_id,r.round_robin_id,r.episode_id,r.round_number,
              case when r.quarantined_at is null then 'runtime_error' else 'runtime_quarantined' end,
              jsonb_build_object('sqlstate',failure_code,'retry_count',r.retry_count,'configuration_epoch',signal.epoch),p_now
            from private.queue_lead_runtime r where r.organization_id=signal.organization_id and r.lead_id=item.lead_id;
        end;
        exit when processed>=p_limit or scanned>=scan_limit;
      end loop;
      if not exists(select 1 from private.queue_lead_runtime r where r.organization_id=signal.organization_id and r.round_robin_id=signal.round_robin_id
        and (r.state in ('auto_assigned','pool_waiting','pool_ready') or
          (r.state='limit_exhausted' and (allowed_assignments=0 or r.assignment_count<allowed_assignments))) and r.quarantined_at is null and r.last_configuration_epoch<signal.epoch) then
        update private.queue_runtime_configuration_rechecks set completed_epoch=signal.epoch,cursor_lead_id=null
          where organization_id=signal.organization_id and round_robin_id=signal.round_robin_id;
      else
        update private.queue_runtime_configuration_rechecks set cursor_lead_id=case when exists(
          select 1 from private.queue_lead_runtime r where r.organization_id=signal.organization_id and r.round_robin_id=signal.round_robin_id
            and (r.state in ('auto_assigned','pool_waiting','pool_ready') or
          (r.state='limit_exhausted' and (allowed_assignments=0 or r.assignment_count<allowed_assignments))) and r.quarantined_at is null and r.last_configuration_epoch<signal.epoch
            and r.lead_id>signal.cursor_lead_id) then signal.cursor_lead_id else null end
          where organization_id=signal.organization_id and round_robin_id=signal.round_robin_id;
      end if;
      exit when processed>=p_limit or scanned>=scan_limit or queues_scanned>=scan_limit;
    end loop;
  end loop;
  update private.queue_runtime_configuration_cursor set last_queue_id=last_queue where singleton;
  return jsonb_build_object('processed',processed,'failed',failed,'busy',busy,'changed',changed);
end;
$function$;

revoke all on function private.capture_queue_runtime_configuration_change(),
  private.process_queue_runtime_configuration_rechecks(integer,timestamptz),
  private.queue_runtime_step(uuid,uuid,timestamptz,boolean,uuid) from public,anon,authenticated,service_role;

commit;
