-- Movimentacao automatica de leads por coluna.
--
-- O gestor cadastra, em cada coluna, regras do tipo "quando acontecer X com o
-- lead que esta aqui, fazer Y". O que a regra faz, em qualquer combinacao:
-- mover para outra coluna, transferir para uma pessoa, avisar alguem e
-- iniciar uma automacao. Tres tabelas, todas no schema private e lidas e
-- gravadas so pela API:
--
--   stage_movement_rules    as regras (uma por gatilho em cada coluna);
--   stage_movement_signals  fila curta de acontecimentos a avaliar (cada um e
--                           avaliado uma vez e apagado uma hora depois);
--   stage_movement_log      o registro de cada decisao (aplicou ou nao, e por que).
--                           outcome 'moved' quer dizer "a regra foi aplicada":
--                           o nome vem da primeira versao, que so movia.
--
-- occurred_at e a hora do acontecimento (relogio de quem enviou a mensagem);
-- recorded_at e a hora em que o CRM o gravou (relogio do banco, o mesmo da
-- entrada do lead na coluna). A regra compara os dois: o acontecimento precisa
-- ter sido gravado depois de o lead entrar na coluna, e nao pode ser antigo.
--
-- Os acontecimentos vem das tabelas que o CRM ja preenche: lead_action_facts
-- (mensagem, ligacao, e-mail, lead marcado como ganho ou perdido) e
-- lead_timeline_events (Agenda). Os gatilhos
-- abaixo so enfileiram um sinal quando a coluna atual do lead tem uma regra
-- ligada para aquele acontecimento, e nunca impedem a gravacao original: se
-- algo falhar aqui, a mensagem ou o compromisso sao gravados do mesmo jeito.
--
-- Tudo em uma transacao: ou entra inteiro, ou nao entra. As chaves e os
-- gatilhos tocam tabelas muito usadas (leads, stages, lead_action_facts); se
-- alguma estiver ocupada, a migration desiste em 5 segundos em vez de
-- segurar a fila de quem esta gravando. Basta rodar de novo.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

create table private.stage_movement_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  stage_id uuid not null references public.stages(id) on delete cascade,
  trigger_kind text not null,
  -- O que a regra faz. Cada acao e opcional; a API exige pelo menos uma.
  target_stage_id uuid references public.stages(id) on delete cascade,
  assign_user_id uuid references public.users(id) on delete set null,
  notify_target text,
  notify_user_id uuid references public.users(id) on delete set null,
  automation_id uuid references public.automations(id) on delete set null,
  wait_minutes integer,
  lost_reason text,
  is_enabled boolean not null default false,
  activated_at timestamptz,
  acting_user_id uuid references public.users(id) on delete set null,
  revision bigint not null default 1,
  next_scan_at timestamptz not null default now(),
  created_by uuid,
  updated_by uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint stage_movement_rules_trigger_kind check (trigger_kind in (
    'agent_contact', 'lead_message', 'appointment_scheduled', 'appointment_completed',
    'appointment_no_show', 'appointment_cancelled', 'lead_silent', 'deal_won', 'deal_lost'
  )),
  constraint stage_movement_rules_distinct_stages check (stage_id <> target_stage_id),
  constraint stage_movement_rules_notify_target
    check (notify_target is null or notify_target in ('assignee', 'user')),
  constraint stage_movement_rules_wait check (
    (trigger_kind = 'lead_silent' and wait_minutes between 5 and 525600)
    or (trigger_kind <> 'lead_silent' and wait_minutes is null)
  ),
  constraint stage_movement_rules_lost_reason
    check (lost_reason is null or char_length(btrim(lost_reason)) between 1 and 300),
  constraint stage_movement_rules_enabled_activation
    check (not is_enabled or activated_at is not null),
  constraint stage_movement_rules_revision check (revision >= 1),
  constraint stage_movement_rules_unique_trigger
    unique (organization_id, stage_id, trigger_kind)
);

create index stage_movement_rules_target_idx
  on private.stage_movement_rules (target_stage_id);
create index stage_movement_rules_timed_scan_idx
  on private.stage_movement_rules (next_scan_at)
  where is_enabled and trigger_kind = 'lead_silent';

create table private.stage_movement_signals (
  id bigint generated always as identity primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  lead_id uuid not null references public.leads(id) on delete cascade,
  trigger_kind text not null,
  occurred_at timestamptz not null,
  recorded_at timestamptz not null,
  source_type text not null,
  source_id text not null,
  attempts integer not null default 0,
  next_attempt_at timestamptz not null default now(),
  processed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint stage_movement_signals_unique_source
    unique (lead_id, trigger_kind, source_type, source_id)
);

-- Um sinal avaliado fica marcado por uma hora antes de ser apagado: enquanto
-- esta na tabela, o mesmo acontecimento nao entra na fila de novo.
create index stage_movement_signals_due_idx
  on private.stage_movement_signals (next_attempt_at, id)
  where processed_at is null;
create index stage_movement_signals_processed_idx
  on private.stage_movement_signals (processed_at)
  where processed_at is not null;

create table private.stage_movement_log (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  rule_id uuid not null,
  lead_id uuid not null references public.leads(id) on delete cascade,
  trigger_kind text not null,
  from_stage_id uuid not null,
  to_stage_id uuid,
  stage_entered_at timestamptz not null,
  trigger_occurred_at timestamptz not null,
  trigger_recorded_at timestamptz not null,
  trigger_source_type text not null,
  trigger_source_id text not null,
  outcome text not null,
  reason text,
  result_stage_entered_at timestamptz,
  acting_user_id uuid,
  -- O que cada acao fez: para quem transferiu, quem foi avisado, qual
  -- automacao comecou ou por que nao comecou.
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  constraint stage_movement_log_outcome check (outcome in ('moved', 'skipped')),
  constraint stage_movement_log_moved_result
    check ((outcome = 'moved') = (result_stage_entered_at is not null))
);

-- Uma regra e aplicada ao mesmo lead no maximo uma vez por passagem pela
-- coluna. Ganho e perdido contam por marcacao: reabrir e marcar de novo e um
-- acontecimento novo.
create unique index stage_movement_log_once_per_passage
  on private.stage_movement_log (
    rule_id, lead_id, stage_entered_at,
    (case when trigger_kind in ('deal_won', 'deal_lost') then trigger_source_id else '' end)
  )
  where outcome = 'moved';
create index stage_movement_log_lead_idx
  on private.stage_movement_log (organization_id, lead_id, created_at desc);
create index stage_movement_log_stage_idx
  on private.stage_movement_log (organization_id, from_stage_id, created_at desc);
create index stage_movement_log_recent_moves_idx
  on private.stage_movement_log (created_at)
  where outcome = 'moved';

alter table private.stage_movement_rules enable row level security;
alter table private.stage_movement_signals enable row level security;
alter table private.stage_movement_log enable row level security;

revoke all on table private.stage_movement_rules from public, anon, authenticated, service_role;
revoke all on table private.stage_movement_signals from public, anon, authenticated, service_role;
revoke all on table private.stage_movement_log from public, anon, authenticated, service_role;

grant select, insert, update, delete on table private.stage_movement_rules to service_role;
grant select, insert, update, delete on table private.stage_movement_signals to service_role;
grant select, insert, update, delete on table private.stage_movement_log to service_role;

-- Mensagem do lead, contato feito pelo corretor (mensagem, ligacao, e-mail) ou
-- lead marcado como ganho ou perdido (pelo card ou ao entrar em uma coluna de
-- Ganho ou Perdido: os dois caminhos gravam a mesma atividade status_change).
create or replace function private.enqueue_stage_movement_fact_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  signal_kind text;
begin
  if new.is_inbound and new.source_type = 'whatsapp_message' then
    signal_kind := 'lead_message';
  elsif new.qualifies_first_outreach and not new.is_automated and not new.is_inbound then
    signal_kind := 'agent_contact';
  elsif new.action_type = 'status_change' and new.source_type = 'activity' then
    signal_kind := case lower(coalesce(new.metadata->>'to_status', ''))
      when 'won' then 'deal_won'
      when 'lost' then 'deal_lost'
    end;
    if signal_kind is null then
      return null;
    end if;
  else
    return null;
  end if;

  insert into private.stage_movement_signals (
    organization_id, lead_id, trigger_kind, occurred_at, recorded_at, source_type, source_id
  )
  select new.organization_id, new.lead_id, signal_kind, new.occurred_at,
         coalesce(new.created_at, now()), 'lead_action_fact', new.id::text
  from public.leads lead
  join private.stage_movement_rules rule
    on rule.organization_id = lead.organization_id
   and rule.stage_id = lead.stage_id
   and rule.trigger_kind = signal_kind
   and rule.is_enabled
  where lead.id = new.lead_id
    and lead.organization_id = new.organization_id
  on conflict do nothing;
  return null;
exception when others then
  -- Nunca derruba a gravacao da mensagem ou da atividade.
  raise warning 'stage movement signal not enqueued (%)', sqlstate;
  return null;
end;
$$;

alter function private.enqueue_stage_movement_fact_signal() owner to postgres;
revoke all on function private.enqueue_stage_movement_fact_signal() from public, anon, authenticated;

drop trigger if exists zz_enqueue_stage_movement_fact_signal on public.lead_action_facts;
create trigger zz_enqueue_stage_movement_fact_signal
after insert on public.lead_action_facts
for each row
when (new.is_inbound or new.qualifies_first_outreach or new.action_type = 'status_change')
execute function private.enqueue_stage_movement_fact_signal();

-- Agenda: visita ou reuniao agendada, realizada, sem comparecimento ou cancelada.
create or replace function private.enqueue_stage_movement_agenda_signal()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  signal_kind text;
begin
  if coalesce(new.metadata->>'event_type', '') not in ('visit', 'meeting') then
    return null;
  end if;
  signal_kind := case new.event_type
    when 'agenda_created' then 'appointment_scheduled'
    when 'agenda_completed' then 'appointment_completed'
    when 'agenda_no_show' then 'appointment_no_show'
    when 'agenda_cancelled' then 'appointment_cancelled'
  end;
  if signal_kind is null then
    return null;
  end if;

  insert into private.stage_movement_signals (
    organization_id, lead_id, trigger_kind, occurred_at, recorded_at, source_type, source_id
  )
  select new.organization_id, new.lead_id, signal_kind, coalesce(new.event_at, new.created_at, now()),
         coalesce(new.created_at, now()), 'lead_timeline_event', new.id::text
  from public.leads lead
  join private.stage_movement_rules rule
    on rule.organization_id = lead.organization_id
   and rule.stage_id = lead.stage_id
   and rule.trigger_kind = signal_kind
   and rule.is_enabled
  where lead.id = new.lead_id
    and lead.organization_id = new.organization_id
  on conflict do nothing;
  return null;
exception when others then
  -- Nunca derruba a gravacao do compromisso.
  raise warning 'stage movement agenda signal not enqueued (%)', sqlstate;
  return null;
end;
$$;

alter function private.enqueue_stage_movement_agenda_signal() owner to postgres;
revoke all on function private.enqueue_stage_movement_agenda_signal() from public, anon, authenticated;

drop trigger if exists zz_enqueue_stage_movement_agenda_signal on public.lead_timeline_events;
create trigger zz_enqueue_stage_movement_agenda_signal
after insert on public.lead_timeline_events
for each row
when (new.event_type in ('agenda_created', 'agenda_completed', 'agenda_no_show', 'agenda_cancelled'))
execute function private.enqueue_stage_movement_agenda_signal();

commit;
