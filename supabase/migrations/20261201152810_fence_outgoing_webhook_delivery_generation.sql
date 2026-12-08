begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.webhooks_integrations
  add column delivery_generation bigint not null default 1;
alter table private.webhook_delivery_outbox
  add column webhook_generation bigint,
  add column send_authorized_at timestamptz,
  add column generation_disposition text,
  add column generation_decided_at timestamptz,
  add constraint webhook_delivery_outbox_generation_disposition_check
    check (generation_disposition is null or generation_disposition in ('hold', 'cancel'));

alter table private.webhook_delivery_outbox
  drop constraint webhook_delivery_outbox_status_check,
  add constraint webhook_delivery_outbox_status_check
    check (status in ('pending', 'delivering', 'retry', 'delivered', 'dead', 'held', 'cancelled'));

-- The historical queue has no trustworthy binding to the earlier endpoint.
update private.webhook_delivery_outbox
set status = 'held',
    generation_disposition = 'hold',
    generation_decided_at = now(),
    last_error = case when status = 'delivering'
      then 'legacy_delivery_outcome_unproven' else 'legacy_delivery_generation_unproven' end,
    lease_owner = null,
    lease_until = null,
    updated_at = now()
where status in ('pending', 'retry', 'delivering') and webhook_generation is null;

create function private.bind_webhook_delivery_generation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select webhook.delivery_generation
  into new.webhook_generation
  from public.webhooks_integrations as webhook
  where webhook.id = new.webhook_id
    and webhook.organization_id = new.organization_id
    and webhook.type = 'outgoing'
    and webhook.is_active = true
    and new.event_type = any(webhook.trigger_events)
  for share;

  if new.webhook_generation is null then
    new.status := 'held';
    new.generation_disposition := 'hold';
    new.generation_decided_at := now();
    new.last_error := 'webhook_generation_unavailable_at_enqueue';
  end if;
  return new;
end;
$$;

create function private.transition_webhook_delivery_generation()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  backlog_policy text := coalesce(nullif(current_setting('vimob.webhook_backlog_policy', true), ''), 'hold');
begin
  new.delivery_generation := old.delivery_generation;
  if old.type <> 'outgoing' and new.type <> 'outgoing' then
    return new;
  end if;

  if row(old.organization_id, old.type, old.webhook_url, old.trigger_events, old.is_active, old.api_token)
       is not distinct from
     row(new.organization_id, new.type, new.webhook_url, new.trigger_events, new.is_active, new.api_token) then
    return new;
  end if;

  if backlog_policy not in ('hold', 'cancel', 'drain') then
    raise exception using errcode = '22023', message = 'webhook_backlog_policy_invalid';
  end if;

  if backlog_policy = 'drain' then
    if exists (
      select 1 from private.webhook_delivery_outbox as delivery
      where delivery.organization_id = old.organization_id and delivery.webhook_id = old.id
        and delivery.webhook_generation = old.delivery_generation
        and delivery.status in ('pending', 'retry', 'delivering')
    ) then
      raise exception using errcode = '55000', message = 'webhook_backlog_not_drained';
    end if;
  else
    update private.webhook_delivery_outbox as delivery
    set status = case
          when delivery.status = 'delivering' and delivery.send_authorized_at is not null then 'delivering'
          when backlog_policy = 'cancel' then 'cancelled'
          else 'held'
        end,
        generation_disposition = backlog_policy,
        generation_decided_at = now(),
        last_error = 'webhook_configuration_changed',
        lease_owner = case when delivery.status = 'delivering' and delivery.send_authorized_at is not null then delivery.lease_owner end,
        lease_until = case when delivery.status = 'delivering' and delivery.send_authorized_at is not null then delivery.lease_until end,
        updated_at = now()
    where delivery.organization_id = old.organization_id and delivery.webhook_id = old.id
      and delivery.webhook_generation = old.delivery_generation
      and delivery.status in ('pending', 'retry', 'delivering');
  end if;

  new.delivery_generation := old.delivery_generation + 1;
  return new;
end;
$$;

-- Require the version-aware claimant during rolling replacement. The legacy
-- UPDATE sees no claimed rows and therefore cannot begin a POST.
create function private.require_webhook_generation_claim()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if old.webhook_generation is distinct from new.webhook_generation then
    raise exception using errcode = '22023', message = 'webhook_delivery_generation_immutable';
  end if;

  if new.status = 'delivering' and (old.status <> 'delivering'
      or new.attempts <> old.attempts or new.lease_owner is distinct from old.lease_owner) then
    if new.webhook_generation is null or new.generation_disposition is not null
      or coalesce(new.lease_owner, '') not like 'webhook-worker-v2-%' then
      return null;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function private.bind_webhook_delivery_generation(),
  private.transition_webhook_delivery_generation(),
  private.require_webhook_generation_claim()
  from public, anon, authenticated, service_role;

create trigger bind_webhook_delivery_generation
  before insert on private.webhook_delivery_outbox
  for each row execute function private.bind_webhook_delivery_generation();
create trigger transition_webhook_delivery_generation
  before update on public.webhooks_integrations
  for each row execute function private.transition_webhook_delivery_generation();
create trigger require_webhook_generation_claim
  before update on private.webhook_delivery_outbox
  for each row execute function private.require_webhook_generation_claim();

create index webhook_delivery_outbox_held_idx
  on private.webhook_delivery_outbox (organization_id, webhook_id)
  where status = 'held';

comment on column private.webhook_delivery_outbox.webhook_generation is
  'Immutable authorized webhook generation. Historical unbound deliveries remain held.';
comment on column private.webhook_delivery_outbox.generation_disposition is
  'Policy chosen when this delivery was superseded. A send already authorized can only settle its prior lease.';

commit;
