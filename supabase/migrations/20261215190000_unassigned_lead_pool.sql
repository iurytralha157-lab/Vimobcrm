-- Bolsao de leads sem responsavel.
--
-- Quando a fila tenta distribuir um lead e nao acha ninguem disponivel (fora do
-- horario de todos), ou quando nenhuma fila atende o lead, ele hoje fica solto:
-- sem responsavel, visivel so para quem ve todos os leads, e quem ve mexe em
-- tudo sem assumir. Com esta migration o lead entra no bolsao:
--
--   * quem esta na audiencia enxerga o lead, mas so le;
--   * para mexer, a pessoa precisa pegar o lead (vira responsavel);
--   * o administrador pode pegar, passar para alguem ou mandar a fila tentar
--     de novo;
--   * a audiencia recebe um aviso so por push;
--   * quando a fila distribuir sozinha (o horario de alguem abriu), o lead sai
--     do bolsao.
--
-- Audiencia: os participantes da fila que recebeu o lead, os lideres das
-- equipes deles e os administradores. Lead que nenhuma fila atende: donos,
-- administradores e gestores.
--
-- O bolsao das filas com "Horario de funcionamento da fila" (queue_lead_runtime)
-- nao muda. Esta tabela cobre as outras filas. As funcoes que o resto do sistema
-- ja consulta para saber se um lead esta em bolsao (queue_pool_read_access e
-- queue_pool_metadata) passam a responder tambem por ela, e por isso as travas
-- que ja existem na API, no WhatsApp, na Agenda e nas regras de leitura valem
-- para os dois bolsoes sem repetir codigo.
--
-- Liberacao por organizacao: modulo 'lead_pool' em organization_modules (super
-- admin > organizacao > "Modulos liberados" > "Bolsao sem responsavel"). Sem o
-- modulo ligado nada entra no bolsao e o comportamento e o de antes. Desligar o
-- modulo tambem solta na hora os leads que estavam no bolsao.
--
-- A entrada no bolsao nunca derruba a chegada do lead: se algo falhar aqui, o
-- lead e gravado do mesmo jeito e segue como antes.
--
-- Tudo em uma transacao. Os gatilhos tocam leads e lead_distribution_events; se
-- alguma estiver ocupada, a migration desiste em 5 segundos. Basta rodar de novo.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '1min';

create table private.unassigned_lead_pool (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  -- Muda a cada entrada no bolsao. Quem pega o lead informa a entrada que viu.
  hold_id uuid not null default gen_random_uuid(),
  -- Fila que tentou distribuir. Nula quando nenhuma fila atende o lead.
  round_robin_id uuid references public.round_robins(id) on delete set null,
  reason text not null,
  distribution_event_id uuid,
  entered_at timestamptz not null default clock_timestamp(),
  released_at timestamptz,
  release_reason text,
  released_to uuid,
  released_by uuid,
  primary key (organization_id, lead_id),
  constraint unassigned_lead_pool_reason
    check (reason in ('no_available_members', 'no_matching_queue', 'queue_closed')),
  constraint unassigned_lead_pool_release_reason
    check (release_reason is null or release_reason in ('claimed', 'assigned', 'distributed', 'closed')),
  constraint unassigned_lead_pool_release_complete
    check ((released_at is null) = (release_reason is null))
);
create unique index unassigned_lead_pool_hold_idx on private.unassigned_lead_pool (hold_id);
create index unassigned_lead_pool_open_idx
  on private.unassigned_lead_pool (organization_id, entered_at)
  where released_at is null;

alter table private.unassigned_lead_pool enable row level security;
revoke all on table private.unassigned_lead_pool from public, anon, authenticated;

create function private.unassigned_lead_pool_enabled(p_org uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.organization_modules module
    where module.organization_id = p_org
      and lower(btrim(module.module_name)) = 'lead_pool'
      and module.is_enabled
  );
$$;

-- Quem enxerga e pode pegar um lead deste bolsao.
create function private.unassigned_lead_pool_audience(p_org uuid, p_queue uuid, p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select case
    when p_actor is null then false
    when p_queue is not null then private.queue_pool_audience(p_org, p_queue, p_actor)
    else private.queue_runtime_actor_active(p_org, p_actor) and (
      private.queue_runtime_actor_admin(p_org, p_actor)
      or exists (
        select 1 from public.organization_members member
        where member.organization_id = p_org and member.user_id = p_actor
          and member.is_active and member.deleted_at is null and member.role = 'manager'
      )
    )
  end;
$$;

-- Quem pode passar o lead para outra pessoa ou mandar a fila tentar de novo.
create function private.unassigned_lead_pool_can_assign(p_org uuid, p_actor uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_actor is not null and private.queue_runtime_actor_admin(p_org, p_actor);
$$;

-- A entrada aberta do lead no bolsao, ou nenhuma linha.
create function private.unassigned_lead_pool_open(p_org uuid, p_lead uuid)
returns setof private.unassigned_lead_pool
language sql stable security definer set search_path = '' as $$
  select hold.*
  from private.unassigned_lead_pool hold
  join public.leads lead on lead.organization_id = hold.organization_id and lead.id = hold.lead_id
  where hold.organization_id = p_org and hold.lead_id = p_lead
    and hold.released_at is null
    and lead.assigned_user_id is null
    and private.unassigned_lead_pool_enabled(p_org);
$$;

-- As duas funcoes abaixo sao as que o sistema inteiro consulta. O comportamento
-- para o bolsao das filas com horario fica identico; so se acrescenta a
-- consulta a esta tabela quando o lead nao esta naquele bolsao.
create or replace function private.queue_pool_read_access(p_organization_id uuid, p_lead_id uuid, p_actor_id uuid)
returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare r private.queue_lead_runtime%rowtype; hold private.unassigned_lead_pool%rowtype;
  trusted boolean; flag_name text; flag text;
begin
  select * into r from private.queue_lead_runtime where organization_id=p_organization_id and lead_id=p_lead_id
    and state in ('pool_waiting','pool_ready','limit_exhausted');
  if found then
    if current_setting('role',true) not in ('none','postgres','service_role') and p_actor_id is distinct from auth.uid() then return false; end if;
    return private.queue_pool_audience(p_organization_id,r.round_robin_id,p_actor_id);
  end if;
  if p_organization_id is null or p_lead_id is null then return null; end if;

  -- Esta funcao roda uma vez por lead em toda listagem. Para nao cobrar uma
  -- segunda busca por lead de quem nem usa o bolsao, a API pergunta uma vez por
  -- consulta se a organizacao tem algum lead no bolsao e guarda a resposta ate
  -- o fim da transacao (medido: menos de 1 microssegundo a mais por lead). A
  -- resposta guardada so vale para a conexao da propria API; quem le pelas
  -- regras de leitura do banco sempre faz a busca completa.
  trusted := coalesce(current_setting('role',true),'none') in ('none','postgres','service_role');
  if trusted then
    flag_name := 'vimob.lead_pool_' || replace(p_organization_id::text,'-','_');
    flag := current_setting(flag_name,true);
    if flag is null or flag = '' then
      flag := case when exists(select 1 from private.unassigned_lead_pool pool
        where pool.organization_id=p_organization_id and pool.released_at is null) then 't' else 'f' end;
      perform set_config(flag_name,flag,true);
    end if;
    if flag = 'f' then return null; end if;
  end if;

  select * into hold from private.unassigned_lead_pool pool
    where pool.organization_id=p_organization_id and pool.lead_id=p_lead_id and pool.released_at is null;
  if not found then return null; end if;
  if not private.unassigned_lead_pool_enabled(p_organization_id) then return null; end if;
  if exists(select 1 from public.leads lead where lead.organization_id=p_organization_id and lead.id=p_lead_id
    and lead.assigned_user_id is not null) then return null; end if;
  if not trusted and p_actor_id is distinct from auth.uid() then return false; end if;
  return private.unassigned_lead_pool_audience(p_organization_id,hold.round_robin_id,p_actor_id);
end;
$$;

create or replace function private.queue_pool_metadata(p_organization_id uuid, p_lead_id uuid, p_actor_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r private.queue_lead_runtime%rowtype; hold private.unassigned_lead_pool%rowtype;
begin
  if private.queue_pool_read_access(p_organization_id,p_lead_id,p_actor_id) is distinct from true then return null; end if;
  select * into r from private.queue_lead_runtime where organization_id=p_organization_id and lead_id=p_lead_id
    and state in ('pool_waiting','pool_ready','limit_exhausted');
  if found then
    return jsonb_build_object('roundRobinId',r.round_robin_id,'episodeId',r.episode_id,'revision',r.revision,'state',r.state,
      'reason',r.reason,'enteredAt',r.entered_pool_at,'nextActionAt',r.next_action_at,
      'canClaim',private.queue_runtime_actor_can_claim(p_organization_id,p_actor_id));
  end if;
  select * into hold from private.unassigned_lead_pool_open(p_organization_id,p_lead_id);
  if not found then return null; end if;
  -- Mesmo formato do outro bolsao, para as telas que ja o entendem. 'kind'
  -- distingue os dois; 'canAssign' libera as acoes do administrador.
  return jsonb_build_object('kind','unassigned','roundRobinId',hold.round_robin_id,'episodeId',hold.hold_id,'revision',1,
    'state','pool_waiting','reason',hold.reason,'enteredAt',hold.entered_at,'nextActionAt',null,
    'canClaim',private.queue_runtime_actor_can_claim(p_organization_id,p_actor_id),
    'canAssign',private.unassigned_lead_pool_can_assign(p_organization_id,p_actor_id));
end;
$$;

-- Aviso so por push para a audiencia. Um aviso por pessoa e por entrada.
create function private.enqueue_unassigned_lead_pool_alert(p_org uuid, p_lead uuid, p_hold uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare hold private.unassigned_lead_pool%rowtype; lead_name text; inserted integer;
begin
  select * into hold from private.unassigned_lead_pool_open(p_org, p_lead) candidate where candidate.hold_id = p_hold;
  if not found then return 0; end if;
  select nullif(btrim(lead.name), '') into lead_name from public.leads lead
    where lead.organization_id = p_org and lead.id = p_lead;

  insert into public.notifications (
    organization_id, user_id, lead_id, type, title, content, body, channel, target_url, metadata
  )
  select p_org, member.user_id, p_lead, 'lead', 'Lead novo no bolsão',
    coalesce(lead_name, 'Um lead') || ' chegou sem responsável. Toque para pegar.',
    coalesce(lead_name, 'Um lead') || ' chegou sem responsável. Toque para pegar.',
    'in_app', '/crm/pipelines?lead=' || p_lead::text,
    jsonb_build_object(
      'event_key', 'lead_pool_available',
      'hold_id', p_hold,
      'round_robin_id', hold.round_robin_id,
      'reason', hold.reason,
      'lead_name', lead_name,
      'dedupe_key', 'lead_pool_available:' || p_hold::text || ':' || member.user_id::text,
      'whatsapp_dispatch_required', false,
      'dispatch', jsonb_build_object(
        'push', jsonb_build_object('required', true, 'status', 'pending'),
        'whatsapp', jsonb_build_object('required', false),
        'email', jsonb_build_object('required', false)
      )
    )
  from public.organization_members member
  where member.organization_id = p_org and member.is_active and member.deleted_at is null
    and private.unassigned_lead_pool_audience(p_org, hold.round_robin_id, member.user_id)
    and not exists (
      select 1 from public.notifications prior
      where prior.organization_id = p_org and prior.user_id = member.user_id
        and prior.metadata->>'dedupe_key' = 'lead_pool_available:' || p_hold::text || ':' || member.user_id::text
    )
    -- Lead do Meta: donos, administradores e gestores ja recebem, na mesma
    -- chegada, o aviso so por push de "entrou sem responsavel". Um aviso por
    -- pessoa basta.
    and not exists (
      select 1 from public.notifications meta_alert
      where meta_alert.organization_id = p_org and meta_alert.user_id = member.user_id
        and meta_alert.lead_id = p_lead
        and meta_alert.metadata->'meta_unassigned_admin_alert' = 'true'::jsonb
        and meta_alert.created_at >= hold.entered_at - interval '10 minutes'
    );
  get diagnostics inserted = row_count;
  return inserted;
end;
$$;

-- O envio confere de novo na hora: o lead ainda esta no bolsao e a pessoa ainda
-- esta na audiencia. So push.
create function private.unassigned_lead_pool_alert_allowed(p_org uuid, p_lead uuid, p_actor uuid, p_hold uuid, p_channel text)
returns boolean
language sql stable security definer set search_path = '' as $$
  select p_channel = 'push' and exists (
    select 1 from private.unassigned_lead_pool_open(p_org, p_lead) hold
    where hold.hold_id = p_hold
      and private.unassigned_lead_pool_audience(p_org, hold.round_robin_id, p_actor)
  );
$$;

-- Entrada no bolsao: a distribuicao terminou sem responsavel. Roda no commit,
-- quando ja se sabe se o lead ficou mesmo sem ninguem.
create function private.capture_unassigned_lead_pool() returns trigger
language plpgsql security definer set search_path = '' as $$
declare captured private.unassigned_lead_pool%rowtype; queue_name text;
begin
  if not private.unassigned_lead_pool_enabled(new.organization_id) then return null; end if;
  -- As filas com horario tem o bolsao delas.
  if new.round_robin_id is not null and private.queue_runtime_is_managed(new.organization_id, new.round_robin_id) then return null; end if;
  if exists (
    select 1 from private.queue_lead_runtime runtime
    where runtime.organization_id = new.organization_id and runtime.lead_id = new.lead_id
  ) then return null; end if;
  if not exists (
    select 1 from public.leads lead
    where lead.organization_id = new.organization_id and lead.id = new.lead_id
      and lead.assigned_user_id is null
      and coalesce(lead.deal_status, 'open') = 'open'
      and not coalesce(lead.operational_effects_suppressed, false)
  ) then return null; end if;

  insert into private.unassigned_lead_pool as hold (
    organization_id, lead_id, round_robin_id, reason, distribution_event_id, entered_at
  )
  values (
    new.organization_id, new.lead_id,
    case when new.outcome = 'no_available_members' then new.round_robin_id end,
    -- A fila estava fora do horario dela (private.queue_hours_gate).
    case when new.outcome = 'no_available_members' and new.result->>'queue_closed' = 'true'
      then 'queue_closed' else new.outcome end,
    new.id, clock_timestamp()
  )
  on conflict (organization_id, lead_id) do update
    set hold_id = gen_random_uuid(),
        round_robin_id = excluded.round_robin_id,
        reason = excluded.reason,
        distribution_event_id = excluded.distribution_event_id,
        entered_at = excluded.entered_at,
        released_at = null, release_reason = null, released_to = null, released_by = null
    -- Lead que ja esta no bolsao continua na mesma entrada: nao avisa de novo.
    where hold.released_at is not null
  returning * into captured;
  if captured.hold_id is null then return null; end if;

  select queue.name into queue_name from public.round_robins queue
    where queue.organization_id = new.organization_id and queue.id = captured.round_robin_id;
  insert into public.lead_timeline_events (organization_id, lead_id, event_type, title, description, metadata, event_at)
  values (
    new.organization_id, new.lead_id, 'lead_pool_entered', 'Lead no bolsão',
    case captured.reason
      when 'no_matching_queue' then 'Nenhuma fila de distribuição atende este lead.'
      when 'queue_closed' then 'A fila estava fora do horário de distribuição.'
      else 'Nenhum responsável disponível na fila.' end,
    jsonb_build_object(
      'hold_id', captured.hold_id, 'reason', captured.reason,
      'round_robin_id', captured.round_robin_id, 'round_robin_name', queue_name,
      'distribution_event_id', new.id
    ),
    captured.entered_at
  );
  perform private.enqueue_unassigned_lead_pool_alert(new.organization_id, new.lead_id, captured.hold_id);
  return null;
exception when others then
  -- Nunca derruba a chegada do lead.
  raise warning 'unassigned lead pool not captured (%)', sqlstate;
  return null;
end;
$$;

create constraint trigger capture_unassigned_lead_pool
  after insert or update of outcome on private.lead_distribution_events
  deferrable initially deferred for each row
  when (new.outcome in ('no_available_members', 'no_matching_queue'))
  execute function private.capture_unassigned_lead_pool();

-- ---------------------------------------------------------------------------
-- Horario da fila (versao leve)
--
-- settings.distribution_hours na fila, no mesmo formato do calendario
-- (version 1, timezone, sete dias). Fora do horario a fila nao distribui: o
-- lead que precisa de responsavel fica no bolsao daquela fila e quem chegar
-- pega. Dentro do horario nada muda. So vale para organizacao com o modulo
-- lead_pool ligado e para fila sem operating_schedule (essas tem o motor delas).
--
-- Nenhuma funcao existente e trocada: quem chama a distribuicao consulta
-- private.queue_hours_gate antes. Ela devolve null quando a distribuicao deve
-- seguir normalmente, e nunca derruba a chegada do lead.
-- ---------------------------------------------------------------------------
create function private.queue_hours_open(p_org uuid, p_queue uuid, p_at timestamptz) returns boolean
language plpgsql stable security definer set search_path = '' as $$
declare hours jsonb; local_at timestamp; weekday integer; at_time time; today jsonb; yesterday jsonb;
begin
  select queue.settings->'distribution_hours' into hours from public.round_robins queue
    where queue.organization_id = p_org and queue.id = p_queue;
  if hours is null or jsonb_typeof(hours) <> 'object' or jsonb_typeof(hours->'days') <> 'array' then return true; end if;
  local_at := coalesce(p_at, clock_timestamp()) at time zone (hours->>'timezone');
  weekday := extract(dow from local_at)::integer;
  at_time := local_at::time;
  select day into today from jsonb_array_elements(hours->'days') day where (day->>'day_of_week')::integer = weekday limit 1;
  if today is not null and (today->>'is_active')::boolean then
    if coalesce((today->>'is_all_day')::boolean, false) then return true; end if;
    if (today->>'start_time')::time < (today->>'end_time')::time then
      if at_time >= (today->>'start_time')::time and at_time < (today->>'end_time')::time then return true; end if;
    -- Janela que vira a noite: hoje vale do inicio ate a meia-noite.
    elsif at_time >= (today->>'start_time')::time then return true;
    end if;
  end if;
  -- Resto da janela de ontem que virou a noite.
  select day into yesterday from jsonb_array_elements(hours->'days') day where (day->>'day_of_week')::integer = (weekday + 6) % 7 limit 1;
  if yesterday is not null and (yesterday->>'is_active')::boolean and not coalesce((yesterday->>'is_all_day')::boolean, false)
     and (yesterday->>'start_time')::time > (yesterday->>'end_time')::time and at_time < (yesterday->>'end_time')::time then
    return true;
  end if;
  return false;
exception when others then
  -- Horario mal gravado nunca fecha a fila.
  return true;
end;
$$;

-- A fila esta fechada agora? So responde sim para fila com horario proprio,
-- sem calendario, em organizacao com o bolsao ligado.
create function private.queue_hours_closed(p_org uuid, p_queue uuid, p_at timestamptz) returns boolean
language sql stable security definer set search_path = '' as $$
  select p_org is not null and p_queue is not null
    and exists (
      select 1 from public.round_robins queue
      where queue.organization_id = p_org and queue.id = p_queue
        and queue.settings ? 'distribution_hours' and not queue.settings ? 'operating_schedule')
    and private.unassigned_lead_pool_enabled(p_org)
    and not private.queue_hours_open(p_org, p_queue, p_at);
$$;

create function private.queue_hours_gate(
  p_organization_id uuid, p_lead_id uuid, p_idempotency_key text, p_round_robin_id uuid,
  p_preserve_assignee boolean, p_source text, p_now timestamptz
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare lead record; queue_id uuid; previous record; event_id uuid; closed jsonb; at_time timestamptz := coalesce(p_now, clock_timestamp());
begin
  if p_organization_id is null or p_lead_id is null or p_idempotency_key is null then return null; end if;
  if not exists (
    select 1 from public.round_robins queue
    where queue.organization_id = p_organization_id and queue.settings ? 'distribution_hours'
  ) then return null; end if;
  select target.assigned_user_id, target.origin_round_robin_id, target.pipeline_id into lead
    from public.leads target where target.organization_id = p_organization_id and target.id = p_lead_id;
  if not found then return null; end if;
  -- Pessoa direta, ou dono que a chamada manda preservar: nao e assunto da fila.
  if lead.assigned_user_id is not null and coalesce(p_preserve_assignee, true) then return null; end if;
  if exists (
    select 1 from private.queue_lead_runtime runtime
    where runtime.organization_id = p_organization_id and runtime.lead_id = p_lead_id
  ) then return null; end if;
  queue_id := coalesce(
    p_round_robin_id, lead.origin_round_robin_id, public.pick_round_robin_for_lead(p_lead_id),
    (select pipeline.default_round_robin_id from public.pipelines pipeline
      where pipeline.organization_id = p_organization_id and pipeline.id = lead.pipeline_id));
  if queue_id is null or not private.queue_hours_closed(p_organization_id, queue_id, at_time) then return null; end if;

  select event.lead_id, event.result, event.outcome into previous from private.lead_distribution_events event
    where event.organization_id = p_organization_id and event.idempotency_key = p_idempotency_key;
  if found then
    -- Pedido repetido: o distribuidor responde o que ja respondeu (ou acusa o conflito).
    if previous.lead_id <> p_lead_id or previous.outcome = 'processing' then return null; end if;
    return previous.result;
  end if;

  event_id := gen_random_uuid();
  closed := jsonb_build_object(
    'success', false, 'reason', 'no_available_members', 'queue_closed', true,
    'lead_id', p_lead_id, 'round_robin_id', queue_id, 'distribution_event_id', event_id);
  insert into private.lead_distribution_events (
    id, organization_id, lead_id, idempotency_key, requested_round_robin_id, round_robin_id,
    source, outcome, result, completed_at)
  values (
    event_id, p_organization_id, p_lead_id, p_idempotency_key, p_round_robin_id, queue_id,
    coalesce(nullif(btrim(p_source), ''), 'queue_hours'), 'no_available_members', closed, at_time);
  return closed;
exception when others then
  raise warning 'queue hours gate skipped (%)', sqlstate;
  return null;
end;
$$;

-- Saida do bolsao: o lead ganhou responsavel (alguem pegou, o administrador
-- passou, ou a fila distribuiu) ou o negocio foi encerrado. Quem pega ou passa
-- informa o motivo em vimob.lead_pool_release = '<motivo>:<quem fez>'.
create function private.release_unassigned_lead_pool() returns trigger
language plpgsql security definer set search_path = '' as $$
declare note text := current_setting('vimob.lead_pool_release', true); stated text; actor uuid;
begin
  stated := nullif(split_part(coalesce(note, ''), ':', 1), '');
  if stated is not null and stated not in ('claimed', 'assigned') then stated := null; end if;
  begin
    actor := nullif(split_part(coalesce(note, ''), ':', 2), '')::uuid;
  exception when invalid_text_representation then
    actor := null;
  end;

  update private.unassigned_lead_pool hold
  set released_at = clock_timestamp(),
      release_reason = case
        when new.assigned_user_id is null then 'closed'
        else coalesce(stated, 'distributed') end,
      released_to = new.assigned_user_id,
      released_by = case when new.assigned_user_id is null or stated is null then null else actor end
  where hold.organization_id = new.organization_id and hold.lead_id = new.id
    and hold.released_at is null;
  return null;
exception when others then
  -- Nunca impede a atribuicao do lead.
  raise warning 'unassigned lead pool not released (%)', sqlstate;
  return null;
end;
$$;

create trigger zz_release_unassigned_lead_pool
  after update of assigned_user_id, deal_status on public.leads
  for each row
  when (
    (new.assigned_user_id is not null and old.assigned_user_id is null)
    or (coalesce(new.deal_status, 'open') <> 'open' and coalesce(old.deal_status, 'open') = 'open')
  )
  execute function private.release_unassigned_lead_pool();

-- O aviso do bolsao e criado so pelo banco.
create function private.guard_unassigned_lead_pool_notification_write() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if current_setting('role', true) in ('authenticated', 'anon') and (
    lower(coalesce(new.metadata->>'event_key', '')) = 'lead_pool_available'
    or (tg_op = 'UPDATE' and lower(coalesce(old.metadata->>'event_key', '')) = 'lead_pool_available')
  ) then raise exception using errcode = '42501', message = 'lead_pool_notification_backend_owned'; end if;
  return new;
end;
$$;

create trigger zz_guard_unassigned_lead_pool_notification_write
  before insert or update on public.notifications
  for each row execute function private.guard_unassigned_lead_pool_notification_write();

do $grants$
declare routine regprocedure;
begin
  foreach routine in array array[
    'private.unassigned_lead_pool_enabled(uuid)'::regprocedure,
    'private.unassigned_lead_pool_audience(uuid,uuid,uuid)'::regprocedure,
    'private.unassigned_lead_pool_can_assign(uuid,uuid)'::regprocedure,
    'private.unassigned_lead_pool_open(uuid,uuid)'::regprocedure,
    'private.enqueue_unassigned_lead_pool_alert(uuid,uuid,uuid)'::regprocedure,
    'private.unassigned_lead_pool_alert_allowed(uuid,uuid,uuid,uuid,text)'::regprocedure,
    'private.capture_unassigned_lead_pool()'::regprocedure,
    'private.release_unassigned_lead_pool()'::regprocedure,
    'private.guard_unassigned_lead_pool_notification_write()'::regprocedure,
    'private.queue_hours_open(uuid,uuid,timestamptz)'::regprocedure,
    'private.queue_hours_closed(uuid,uuid,timestamptz)'::regprocedure,
    'private.queue_hours_gate(uuid,uuid,text,uuid,boolean,text,timestamptz)'::regprocedure
  ] loop
    execute format('alter function %s owner to postgres', routine);
    execute format('revoke all on function %s from public, anon, authenticated', routine);
  end loop;
end
$grants$;

commit;
