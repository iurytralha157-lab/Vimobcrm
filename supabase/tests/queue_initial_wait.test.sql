begin;

do $legacy$
declare
  org constant uuid := '10000000-0000-4000-8000-000000000001';
  queue constant uuid := '20000000-0000-4000-8000-000000000001';
  source text;
  lead uuid;
  result jsonb;
begin
  insert into public.organizations(id) values (org);
  insert into public.round_robins(id,organization_id) values (queue,org);
  foreach source in array array['site','webhook','grupo_olx','meta','whatsapp','silent'] loop
    insert into public.leads(id,organization_id,origin_round_robin_id,source,operational_effects_suppressed)
      values (gen_random_uuid(),org,queue,source,source='silent') returning id into lead;
    result:=private.distribute_lead(org,lead,'wait:'||source,queue,false,source);
    perform private.fixture_assert(result->>'reason'='no_available_members','the real allocator records an initial wait');
    perform private.fixture_assert(not exists(select 1 from public.lead_redistribution_jobs where lead_id=lead),
      'canonical wait allows provider intake to persist its specialized job first');
    if source in ('meta','whatsapp') then
      insert into public.lead_redistribution_jobs(organization_id,lead_id,round_robin_id,due_at,metadata)
      values (org,lead,queue,clock_timestamp(),jsonb_build_object(
        'source',case when source='meta' then 'meta_lead_ads' else 'managed_whatsapp' end,
        'initial_distribution_pending',true,'provider_receipt','synthetic'));
    end if;
  end loop;

  insert into public.leads(id,organization_id,origin_round_robin_id,source)
    values (gen_random_uuid(),org,queue,'retry') returning id into lead;
  perform private.distribute_lead(org,lead,'initial-distribution-pending:stopped:attempt_1',queue,false,'site');
end;
$legacy$;

set constraints private.capture_canonical_initial_distribution_wait immediate;

do $adoption$
declare
  org constant uuid := '10000000-0000-4000-8000-000000000001';
  queue constant uuid := '20000000-0000-4000-8000-000000000001';
  candidate record;
  response jsonb;
begin
  perform private.fixture_assert((select count(*) from public.lead_redistribution_jobs)=5,
    'durable jobs for all three generic producers and two specialized producers, not for silent or retry intake');
  perform private.fixture_assert((select count(*) from public.lead_redistribution_jobs
    where metadata->>'provider_receipt'='synthetic')=2,'provider identities survive the deferred fallback');
  perform private.fixture_assert((select count(*) from public.lead_redistribution_jobs
    where metadata->>'initial_distribution_pending'='true'
      and metadata->>'initial_distribution_canonical_event_id' is not null
      and current_assigned_user_id is null and warning_due_at is null)=3,'generic waits carry a proven canonical receipt');
  for candidate in select l.id as lead,l.source,j.id as job
    from public.leads l join public.lead_redistribution_jobs j on j.lead_id=l.id
    where j.metadata ? 'initial_distribution_canonical_event_id'
  loop
    response:=private.distribute_lead(org,candidate.lead,'wait:'||candidate.source,queue,false,candidate.source);
    perform private.fixture_assert(response->>'reason'='no_available_members','the waiting receipt replays idempotently');
  end loop;
  perform private.fixture_assert((select count(*) from public.lead_redistribution_jobs)=5,
    'replaying a canonical wait adds no jobs');

  update public.round_robins set settings=jsonb_build_object('operating_schedule',jsonb_build_object(
    'version',1,'timezone','UTC','days',(select jsonb_agg(jsonb_build_object(
      'day_of_week',d,'is_active',true,'is_all_day',true,'start_time',null,'end_time',null))
      from generate_series(0,6)d))) where id=queue;
  for candidate in select j.id as job,j.lead_id from public.lead_redistribution_jobs j
    where j.metadata ? 'initial_distribution_canonical_event_id'
  loop
    perform private.fixture_assert(private.queue_runtime_legacy_adoption_kind(org,candidate.lead_id,queue,candidate.job)='initial',
      'calendar activation can adopt a proven canonical job');
  end loop;
end;
$adoption$;

-- The fixture withdraws the roster after the new lead's preliminary eligibility
-- check, before the SQL allocator's candidate selection. Production can see the
-- same outcome when a member shift ends across those two reads.
create function private.fixture_end_initial_wait_shift() returns trigger
language plpgsql as $function$
begin
  if new.idempotency_key='wait:boundary-miss' then
    update public.round_robin_members set is_active=false
    where organization_id=new.organization_id and round_robin_id=new.requested_round_robin_id;
  end if;
  return new;
end;
$function$;
create trigger fixture_end_initial_wait_shift after insert on private.lead_distribution_events
  for each row execute function private.fixture_end_initial_wait_shift();

create function private.fixture_reject_initial_wait_assignment() returns trigger
language plpgsql as $function$
begin
  if new.assigned_user_id is not null and new.source='boundary-guard' then
    raise exception using errcode='23514',message='managed_queue_window_or_recipient_closed';
  elsif new.assigned_user_id is not null and new.source='unrelated-constraint' then
    raise exception using errcode='23514',message='fixture_unrelated_assignment_constraint';
  end if;
  return new;
end;
$function$;
create trigger fixture_reject_initial_wait_assignment before update of assigned_user_id on public.leads
  for each row execute function private.fixture_reject_initial_wait_assignment();

do $boundary$
declare
  org constant uuid := '10000000-0000-4000-8000-000000000001';
  queue constant uuid := '20000000-0000-4000-8000-000000000001';
  member constant uuid := '30000000-0000-4000-8000-000000000001';
  broker constant uuid := '40000000-0000-4000-8000-000000000001';
  source text;
  lead uuid;
  result jsonb;
begin
  insert into public.users(id,name) values (broker,'Synthetic broker');
  insert into public.organization_members(organization_id,user_id) values (org,broker);
  insert into public.round_robin_members(id,organization_id,round_robin_id,user_id,position)
    values (member,org,queue,broker,1);
  foreach source in array array['boundary-miss','boundary-guard','unrelated-constraint'] loop
    update public.round_robin_members set is_active=true where id=member;
    insert into public.leads(id,organization_id,origin_round_robin_id,source)
      values (gen_random_uuid(),org,queue,source) returning id into lead;
    begin
      result:=private.distribute_lead(org,lead,'wait:'||source,queue,false,'site');
      perform private.fixture_assert(source<>'unrelated-constraint','an unrelated check violation must not be converted to a wait');
      perform private.fixture_assert(result->>'reason'='no_available_members',
        'a recipient that became unavailable during assignment becomes a durable wait');
      perform private.fixture_assert((select state='pool_ready' and next_action_at is not null
        from private.queue_lead_runtime where lead_id=lead),'the late miss enters the same runtime as an early miss');
      perform private.fixture_assert((select count(*) from private.lead_distribution_events where lead_id=lead)=1,
        'one canonical receipt covers each wait, including a guard rollback');
      perform private.fixture_assert(not exists(select 1 from public.lead_redistribution_jobs where lead_id=lead),
        'calendar waits are owned by the runtime');
    exception when check_violation then
      if source<>'unrelated-constraint' or sqlerrm<>'fixture_unrelated_assignment_constraint' then raise; end if;
    end;
  end loop;

  update public.leads l set source='site'
  where l.organization_id=org and l.source in ('boundary-miss','boundary-guard');
  update private.queue_lead_runtime set next_action_at=clock_timestamp()-interval '1 second'
  where organization_id=org;
  perform private.process_queue_runtime_batch(50,clock_timestamp());
  perform private.fixture_assert((select count(*) from private.queue_lead_runtime r
    join public.leads l on l.organization_id=r.organization_id and l.id=r.lead_id
    where l.organization_id=org and l.assigned_user_id=broker and r.state='auto_assigned')=2,
    'the worker assigns both durable waits after availability returns');
  perform private.fixture_assert((select count(*) from public.assignments_log
    where organization_id=org and reason='canonical_round_robin')=2,
    'every deferred managed lead resumes exactly once');
end;
$boundary$;

rollback;
