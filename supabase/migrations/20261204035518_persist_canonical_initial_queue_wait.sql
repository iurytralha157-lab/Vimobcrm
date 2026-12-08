begin;
set local lock_timeout = '5s';
set local statement_timeout = '1min';

-- Run after channel-specific intake has had the opportunity to store its own
-- job and provider identity. This also covers SQL and Edge callers of the
-- canonical allocator without requiring each caller to handle every outcome.
create function private.capture_canonical_initial_distribution_wait() returns trigger
language plpgsql security definer set search_path = '' as $function$
begin
  insert into public.lead_redistribution_jobs (
    organization_id, lead_id, round_robin_id, max_attempts, timeout_minutes,
    warning_minutes, enrolled_at, due_at, metadata
  )
  select q.organization_id, l.id, q.id, 0, 20, 0, e.created_at, e.created_at,
    jsonb_build_object(
      'source', e.source,
      'initial_distribution_pending', true,
      'allow_assigned_redistribution', false,
      'initial_distribution_canonical_event_id', e.id
    )
  from private.lead_distribution_events e
  join public.round_robins q on q.organization_id=e.organization_id and q.id=e.round_robin_id
  join public.leads l on l.organization_id=e.organization_id and l.id=e.lead_id
  join public.organizations o on o.id=e.organization_id and coalesce(o.is_active,true)
  where e.id=new.id and e.outcome='no_available_members'
    and coalesce(q.is_active,true) and q.deleted_at is null
    and not (coalesce(q.settings,'{}'::jsonb) ? 'operating_schedule')
    and l.assigned_user_id is null and coalesce(l.deal_status,'open')='open'
    and not coalesce(l.operational_effects_suppressed,false)
    and not exists(select 1 from public.assignments_log a
      where a.organization_id=l.organization_id and a.lead_id=l.id)
  on conflict (lead_id) where status in ('pending','warning_sent') do nothing;
  return null;
end;
$function$;
revoke all on function private.capture_canonical_initial_distribution_wait()
  from public, anon, authenticated, service_role;

create constraint trigger capture_canonical_initial_distribution_wait
  after insert or update of outcome on private.lead_distribution_events
  deferrable initially deferred for each row
  when (new.outcome='no_available_members' and new.round_robin_id is not null
    and new.idempotency_key not like 'initial-distribution-pending:%'
    and new.idempotency_key not like 'meta-pending:%'
    and new.idempotency_key not like 'managed-whatsapp-pending:%')
  execute function private.capture_canonical_initial_distribution_wait();

-- If a waiting legacy queue gains a calendar, the canonical receipt is the
-- evidence for adoption. The existing ownership, activity and safety checks
-- also apply to these jobs.
do $handoff$
declare
  definition text;
  previous constant text := $before$        or (j.metadata->>'source'='meta_lead_ads' and private.queue_runtime_meta_initial_pending_proven(p_org,p_lead,p_queue,p_job)))
      then 'initial'$before$;
  replacement constant text := $after$        or (j.metadata->>'source'='meta_lead_ads' and private.queue_runtime_meta_initial_pending_proven(p_org,p_lead,p_queue,p_job))
        or exists(select 1 from private.lead_distribution_events e
          where e.organization_id=p_org and e.lead_id=p_lead and e.round_robin_id=p_queue
            and e.outcome='no_available_members' and e.source=j.metadata->>'source'
            and e.id=case when j.metadata->>'initial_distribution_canonical_event_id'
              ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
              then (j.metadata->>'initial_distribution_canonical_event_id')::uuid end))
      then 'initial'$after$;
begin
  select replace(pg_get_functiondef(p.oid), E'\r\n', E'\n') into definition
  from pg_proc p where p.oid=to_regprocedure('private.queue_runtime_legacy_adoption_kind(uuid,uuid,uuid,uuid)')
    and p.prosecdef and 'search_path=""'=any(p.proconfig);
  if definition is null or length(definition)-length(replace(definition,previous,''))<>length(previous) then
    raise exception using errcode='55000',message='queue_runtime_unknown_initial_wait_handoff';
  end if;
  execute replace(definition,previous,replacement);
end;
$handoff$;

-- The final ownership guard may observe the closing boundary after the
-- initial eligibility check. Capture that wait without swallowing unrelated
-- constraints or recording another event for a completed canonical attempt.
do $managed_boundary$
declare
  definition text;
  previous constant text := $before$      result:=private.distribute_lead_legacy_before_queue_runtime(p_organization_id,p_lead_id,p_idempotency_key,qid,false,p_source,now_at);
      delete from private.queue_runtime_commands where transaction_id=txid_current() and organization_id=p_organization_id and lead_id=p_lead_id;
      if result->>'reason'='assigned' then$before$;
  replacement constant text := $after$      begin
        result:=private.distribute_lead_legacy_before_queue_runtime(p_organization_id,p_lead_id,p_idempotency_key,qid,false,p_source,now_at);
      exception when check_violation then
        if sqlerrm<>'managed_queue_window_or_recipient_closed' then raise; end if;
        result:=null;
      end;
      delete from private.queue_runtime_commands where transaction_id=txid_current() and organization_id=p_organization_id and lead_id=p_lead_id;
      if result is null or result->>'reason'='no_available_members' then
        now_at:=clock_timestamp();
        w:=private.queue_window(p_organization_id,qid,now_at);
        perform private.queue_runtime_enroll(p_organization_id,p_lead_id,qid,now_at);
        if coalesce((w->>'open')::boolean,false) then
          w:=private.queue_runtime_pool(p_organization_id,p_lead_id,'no_available_members',now_at,w)
            ||jsonb_build_object('reason','no_available_members');
        else
          w:=private.queue_runtime_pool(p_organization_id,p_lead_id,'queue_closed',now_at,w);
        end if;
        if result is not null then return result; end if;
        result:=w;
      elsif result->>'reason'='assigned' then$after$;
  previous_return constant text := $before$      end if;
      return result;
    end if;
  end if;
  event_id:=gen_random_uuid();$before$;
  replacement_return constant text := $after$        return result;
      else
        return result;
      end if;
    end if;
  end if;
  event_id:=gen_random_uuid();$after$;
begin
  select replace(pg_get_functiondef(p.oid), E'\r\n', E'\n') into definition
  from pg_proc p where p.oid=to_regprocedure('private.distribute_lead(uuid,uuid,text,uuid,boolean,text,timestamptz)')
    and p.prosecdef and 'search_path=""'=any(p.proconfig);
  if definition is null or length(definition)-length(replace(definition,previous,''))<>length(previous)
    or length(definition)-length(replace(definition,previous_return,''))<>length(previous_return) then
    raise exception using errcode='55000',message='queue_runtime_unknown_initial_wait_boundary';
  end if;
  execute replace(replace(definition,previous,replacement),previous_return,replacement_return);
end;
$managed_boundary$;

commit;
