begin;

do $test$
declare
  org uuid:='10000000-0000-4000-8000-000000000070';
  team uuid:='20000000-0000-4000-8000-000000000070';
  a uuid:='30000000-0000-4000-8000-000000000071';
  b uuid:='30000000-0000-4000-8000-000000000072';
  c uuid:='30000000-0000-4000-8000-000000000073';
  member_a uuid:='40000000-0000-4000-8000-000000000071';
  member_b uuid:='40000000-0000-4000-8000-000000000072';
  sequential uuid:='50000000-0000-4000-8000-000000000071';
  weighted uuid:='50000000-0000-4000-8000-000000000072';
  scheduled uuid:='50000000-0000-4000-8000-000000000073';
  at timestamptz:='2026-12-07 11:00:00+00';
  recipient record;
  choice uuid;
  a_total integer:=0;
  b_total integer:=0;
  c_total integer:=0;
  schedule jsonb;
  candidates jsonb:=jsonb_build_array(jsonb_build_object('id',a),jsonb_build_object('id',b));
begin
  insert into public.organizations(id) values(org);
  insert into public.teams(id,organization_id) values(team,org);
  insert into public.users(id,name) values(a,'A'),(b,'B'),(c,'C');
  insert into public.organization_members(organization_id,user_id) values(org,a),(org,b),(org,c);
  insert into public.team_members(id,organization_id,team_id,user_id,created_at)
    values(member_a,org,team,a,at-interval '1 day'),(member_b,org,team,b,at);
  insert into public.member_availability(organization_id,team_member_id,day_of_week,start_time,end_time)
    values(org,member_a,1,'08:00','18:00'),(org,member_b,1,'07:00','18:00');
  insert into public.round_robins(id,organization_id,strategy) values(sequential,org,'simple'),(weighted,org,'weighted');
  insert into public.round_robin_members(id,organization_id,round_robin_id,team_id,position)
    values('60000000-0000-4000-8000-000000000071',org,sequential,team,1);
  insert into public.round_robin_members(id,organization_id,round_robin_id,user_id,team_id,weight,position)
    values('60000000-0000-4000-8000-000000000072',org,weighted,null,team,1,1),
          ('60000000-0000-4000-8000-000000000073',org,weighted,c,null,3,2);
  execute pg_catalog.format('create sequence private.%I start with 64',private.round_robin_ticket_sequence_name(sequential));

  perform private.fixture_assert(not exists(
    select 1 from private.allocate_initial_queue_recipient(org,sequential,'simple',false,1,'06:59',at)
  ),'before the shift there is no ticket or selection');
  perform private.fixture_assert(not exists(select 1 from private.queue_distribution_cursors where round_robin_id=sequential),
    'an empty eligibility set does not create or advance a cursor');

  begin
    select * into recipient from private.allocate_initial_queue_recipient(org,sequential,'simple',false,1,'07:55',at);
    perform private.fixture_assert(recipient.user_id=b and recipient.ticket=64,'first attempt continues the legacy ticket sequence');
    raise exception using errcode='PT001';
  exception when sqlstate 'PT001' then null;
  end;
  select * into recipient from private.allocate_initial_queue_recipient(org,sequential,'simple',false,1,'07:55',at);
  perform private.fixture_assert(recipient.user_id=b and recipient.ticket=64,'rollback preserves the recipient and ticket');
  select * into recipient from private.allocate_initial_queue_recipient(org,sequential,'simple',false,1,'08:00',at);
  perform private.fixture_assert(recipient.user_id=a and recipient.ticket=65,'returning teammate takes the next turn once eligible');
  select * into recipient from private.allocate_initial_queue_recipient(org,sequential,'simple',false,1,'08:01',at);
  perform private.fixture_assert(recipient.user_id=b and recipient.ticket=66,'single team entry continues rotating among teammates');

  for i in 1..40 loop
    select * into recipient from private.allocate_initial_queue_recipient(org,weighted,'weighted',false,1,'08:00',at);
    perform private.fixture_assert(recipient.ticket=i,'weighted assignments persist one transactional ticket per assignment');
    a_total:=a_total+case when recipient.user_id=a then 1 else 0 end;
    b_total:=b_total+case when recipient.user_id=b then 1 else 0 end;
    c_total:=c_total+case when recipient.user_id=c then 1 else 0 end;
  end loop;
  perform private.fixture_assert(a_total=5 and b_total=5 and c_total=30,
    'a 1:3 mix gives the team ten turns total and rotates its teammates within those turns');

  select jsonb_build_object('version',1,'timezone','America/Sao_Paulo','days',jsonb_agg(jsonb_build_object(
    'day_of_week',n,'is_active',true,'is_all_day',false,'start_time','08:00','end_time','18:00')))
    into schedule from generate_series(0,6)n;
  insert into public.round_robins(id,organization_id,strategy,settings)
    values(scheduled,org,'simple',jsonb_build_object('operating_schedule',schedule));
  insert into public.round_robin_members(id,organization_id,round_robin_id,team_id,position)
    values('60000000-0000-4000-8000-000000000074',org,scheduled,team,1);
  perform private.fixture_assert(not exists(
    select 1 from private.allocate_initial_queue_recipient(org,scheduled,'simple',false,1,'07:59',at-interval '1 second')
  ),'an available teammate cannot bypass the queue schedule');
  select * into recipient from private.allocate_initial_queue_recipient(org,scheduled,'simple',false,1,'08:00',at);
  perform private.fixture_assert(recipient.user_id=a and recipient.ticket=1,'managed queue begins at its exact opening');
  select * into recipient from private.allocate_initial_queue_recipient(org,scheduled,'simple',false,1,'08:00',at);
  perform private.fixture_assert(recipient.user_id=b and recipient.ticket=2,'managed queue rotates its first assignments too');

  choice:=private.pick_durable_queue_recipient(org,weighted,'redistribution',candidates);
  perform private.fixture_assert(choice=a,'redistribution has its own cursor');
  perform private.fixture_assert(private.pick_durable_queue_recipient(org,weighted,'redistribution',candidates)=a,
    'preview does not consume the next turn');
  perform private.fixture_assert(private.confirm_durable_queue_recipient(org,weighted,'redistribution',candidates,choice)=1,
    'a confirmation advances only its own cursor once');
  perform private.fixture_assert(private.pick_durable_queue_recipient(org,weighted,'redistribution',candidates)=b,
    'the next redistribution goes to the other eligible person');
end;
$test$;

rollback;
