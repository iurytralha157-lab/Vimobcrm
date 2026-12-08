-- Composed by test-queue-runtime-sql.mjs in its disposable in-memory database.
begin;
do $test$
declare
  org uuid:=gen_random_uuid(); m_queue uuid:=gen_random_uuid(); old_queue uuid:=gen_random_uuid();
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); c uuid:=gen_random_uuid();
  l uuid; res jsonb; selected uuid; test_lead uuid;
  anchor timestamptz:=date_trunc('minute',clock_timestamp());
  opening timestamptz:=anchor-interval '1 hour'; closing timestamptz:=anchor+interval '3 hours';
  previous_closing timestamptz:=closing-interval '1 day'; schedule_settings jsonb; stamp timestamptz;
  expected uuid[]:=array[b,c,b,c];
begin
  insert into public.organizations(id) values(org);
  insert into public.users(id,name) values(a,'A'),(b,'B'),(c,'C');
  insert into public.organization_members(organization_id,user_id,role) values(org,a,'user'),(org,b,'user'),(org,c,'user');
  select jsonb_build_object('version',1,'timezone','America/Sao_Paulo','days',jsonb_agg(jsonb_build_object('day_of_week',n,'is_active',true,'is_all_day',false,
    'start_time',to_char(opening at time zone 'America/Sao_Paulo','HH24:MI'),'end_time',to_char(closing at time zone 'America/Sao_Paulo','HH24:MI'))))
    into schedule_settings from generate_series(0,6)n;
  insert into public.round_robins(id,organization_id,strategy,settings) values
    (m_queue,org,'simple',jsonb_build_object('operating_schedule',schedule_settings,'enable_redistribution',true,
      'redistribution_timeout_minutes',20,'redistribution_warning_minutes',0,'redistribution_max_attempts',9)),
    (old_queue,org,'simple','{}'::jsonb);
  insert into public.round_robin_members(id,organization_id,round_robin_id,user_id,position,weight)
    select gen_random_uuid(),org,q.id,u.id,u.position,1
    from (values (m_queue),(old_queue)) q(id) cross join (values(a,1),(b,2),(c,3)) u(id,position);

  for idx in 1..4 loop
    l:=gen_random_uuid();
    insert into public.leads(id,organization_id,origin_round_robin_id,assigned_user_id,assigned_at)
      values(l,org,m_queue,a,previous_closing-interval '10 minutes');
    perform private.queue_runtime_enroll(org,l,m_queue,previous_closing-interval '10 minutes');
    res:=private.queue_runtime_step(org,l,previous_closing);
    perform private.fixture_assert(res->>'reason'='queue_closed','closure creates pool receipt');
    res:=private.queue_runtime_step(org,l,opening);
    perform private.fixture_assert(res->>'assigned_user_id'=expected[idx]::text,'managed sequence B C B C');
    test_lead:=l;

    l:=gen_random_uuid();
    insert into public.leads(id,organization_id,origin_round_robin_id,assigned_user_id,assigned_at)
      values(l,org,old_queue,a,previous_closing-interval '10 minutes');
    select candidate.user_id into selected from private.preview_round_robin_redistribution_candidate(org,l,old_queue,a) candidate;
    perform private.fixture_assert(selected=expected[idx],'legacy sequence B C B C');
    select candidate.user_id into selected from private.preview_round_robin_redistribution_candidate(org,l,old_queue,a) candidate;
    perform private.fixture_assert(selected=expected[idx],'preview never advances the cursor');
    update public.leads set assigned_user_id=selected where organization_id=org and id=l;
    insert into public.round_robin_logs(organization_id,round_robin_id,lead_id,assigned_user_id,reason)
      values(org,old_queue,l,selected,'auto_redistribution');
  end loop;
  perform private.fixture_assert((select count(*)=2 from private.queue_distribution_cursors where organization_id=org
    and lane='redistribution' and turn_no=4),'four confirmed independent transitions per queue');
  l:=gen_random_uuid();
  insert into public.leads(id,organization_id,origin_round_robin_id,assigned_user_id,assigned_at)
    values(l,org,old_queue,a,previous_closing-interval '10 minutes');
  begin
    select candidate.user_id into selected from private.preview_round_robin_redistribution_candidate(org,l,old_queue,a) candidate;
    update public.leads set assigned_user_id=selected where organization_id=org and id=l;
    insert into public.round_robin_logs(organization_id,round_robin_id,lead_id,assigned_user_id,reason)
      values(org,old_queue,l,selected,'auto_redistribution');
    raise exception 'forced rollback after assignment';
  exception when raise_exception then
    if sqlerrm<>'forced rollback after assignment' then raise; end if;
  end;
  perform private.fixture_assert((select assigned_user_id=a from public.leads where organization_id=org and id=l),
    'rolled back transfer could not change the owner');
  perform private.fixture_assert((select turn_no=4 from private.queue_distribution_cursors
    where organization_id=org and round_robin_id=old_queue and lane='redistribution'),
    'rolled back transfer did not consume the durable turn');
  update public.round_robins set settings=settings||'{"redistribution_timeout_minutes":120,"redistribution_max_attempts":1}' where id=m_queue;
  res:=private.queue_runtime_step(org,test_lead,opening+interval '21 minutes');
  perform private.fixture_assert(res->>'reason'='queue_waiting','extended deadline applies to an active assignment');
  perform private.fixture_assert((select due_at=opening+interval '120 minutes' and max_assignments=1 and assignment_count=1
    from private.queue_lead_runtime where organization_id=org and lead_id=test_lead),'new policy retains elapsed time and prior transfer count');
  stamp:=opening+interval '121 minutes';
  res:=private.queue_runtime_step(org,test_lead,stamp);
  perform private.fixture_assert(res->>'reason'='queue_limit_reached','new maximum prevents the next automatic transfer');
  update public.round_robins set settings=settings||'{"redistribution_max_attempts":2}' where id=m_queue;
  perform private.process_queue_runtime_configuration_rechecks(50,stamp);
  perform private.fixture_assert((select assigned_user_id=b from public.leads where organization_id=org and id=test_lead),
    'higher max wakes exhausted lead and preserves unvisited-recipient preference');
end;
$test$;
rollback;
