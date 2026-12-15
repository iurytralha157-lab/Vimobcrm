-- Regras de movimentacao do funil inteiro.
--
-- Ate aqui cada regra pertencia a uma coluna. Agora uma regra pode pertencer
-- ao funil (pipeline): "em qualquer coluna deste funil, quando marcarem uma
-- visita, mover para a coluna tal". A regra do funil vale onde a coluna nao
-- tem regra ligada para o mesmo gatilho; quando tem, vale a da coluna.
--
-- No funil so entram os gatilhos que fazem sentido em qualquer coluna:
-- agenda, lead sem responder, ganho e perdido. "Corretor fez contato" e
-- "Lead respondeu" continuam por coluna.
--
-- Uma regra tem coluna ou tem funil, nunca os dois. As regras que ja existem
-- nao mudam: continuam com a coluna preenchida e o funil vazio.
--
-- Os dois gatilhos do banco passam a enfileirar o sinal tambem quando o funil
-- do lead tem regra ligada para o acontecimento. Continuam sem nunca impedir a
-- gravacao original da mensagem, da atividade ou do compromisso.

begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table private.stage_movement_rules
  add column pipeline_id uuid references public.pipelines(id) on delete cascade;

alter table private.stage_movement_rules
  alter column stage_id drop not null;

alter table private.stage_movement_rules
  add constraint stage_movement_rules_scope
    check ((stage_id is null) <> (pipeline_id is null)),
  add constraint stage_movement_rules_pipeline_triggers
    check (pipeline_id is null or trigger_kind in (
      'appointment_scheduled', 'appointment_completed', 'appointment_no_show',
      'appointment_cancelled', 'lead_silent', 'deal_won', 'deal_lost'
    ));

-- Uma regra por gatilho em cada funil (a unicidade por coluna ja existe e nao
-- alcanca as linhas sem coluna).
create unique index stage_movement_rules_unique_pipeline_trigger
  on private.stage_movement_rules (organization_id, pipeline_id, trigger_kind)
  where pipeline_id is not null;

-- Mensagem do lead, contato feito pelo corretor ou lead marcado como ganho ou
-- perdido. Ganho e perdido tambem podem ter regra no funil.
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
  where lead.id = new.lead_id
    and lead.organization_id = new.organization_id
    and (
      exists (
        select 1 from private.stage_movement_rules rule
        where rule.organization_id = lead.organization_id
          and rule.stage_id = lead.stage_id
          and rule.trigger_kind = signal_kind
          and rule.is_enabled
      )
      or exists (
        select 1 from private.stage_movement_rules rule
        where rule.organization_id = lead.organization_id
          and rule.pipeline_id = lead.pipeline_id
          and rule.trigger_kind = signal_kind
          and rule.is_enabled
      )
    )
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
  where lead.id = new.lead_id
    and lead.organization_id = new.organization_id
    and (
      exists (
        select 1 from private.stage_movement_rules rule
        where rule.organization_id = lead.organization_id
          and rule.stage_id = lead.stage_id
          and rule.trigger_kind = signal_kind
          and rule.is_enabled
      )
      or exists (
        select 1 from private.stage_movement_rules rule
        where rule.organization_id = lead.organization_id
          and rule.pipeline_id = lead.pipeline_id
          and rule.trigger_kind = signal_kind
          and rule.is_enabled
      )
    )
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

commit;
