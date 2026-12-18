-- Public API v1 grows beyond "create lead": each API key now carries the list of
-- things it may do (scopes), and outgoing webhooks gain the "lead.stage_changed"
-- event (a lead moved to another column of the funnel).
--
-- Existing keys keep exactly what they could do before: only create leads.
-- The Go API reads the new column through to_jsonb(...) so it keeps working,
-- with the old behaviour, while this migration is not applied yet.

alter table public.organization_api_keys
  add column if not exists scopes text[] not null default array['leads:write']::text[];

alter table public.organization_api_keys
  drop constraint if exists organization_api_keys_scopes_check;

alter table public.organization_api_keys
  add constraint organization_api_keys_scopes_check
  check (
    cardinality(scopes) between 1 and 4
    and scopes <@ array['leads:write', 'leads:read', 'properties:read', 'properties:write']::text[]
  );

comment on column public.organization_api_keys.scopes is
  'What the key may do on /v1/public/api: leads:write, leads:read, properties:read, properties:write.';

alter table public.webhooks_integrations
  drop constraint if exists webhooks_integrations_outgoing_contract_check;

alter table public.webhooks_integrations
  add constraint webhooks_integrations_outgoing_contract_check
  check (
    type <> 'outgoing'
    or (
      webhook_url is not null
      and webhook_url ~ '^https://[^[:space:]]+$'
      and trigger_events is not null
      and cardinality(trigger_events) between 1 and 3
      and trigger_events <@ array['lead.created', 'lead.reentered', 'lead.stage_changed']::text[]
    )
  );

alter table private.webhook_delivery_outbox
  drop constraint if exists webhook_delivery_outbox_event_type_check;

alter table private.webhook_delivery_outbox
  add constraint webhook_delivery_outbox_event_type_check
  check (event_type in ('lead.created', 'lead.reentered', 'lead.stage_changed'));

-- Every stage change of a lead (manual drag, automation, distribution, API) is
-- fanned out in the same transaction, like the lead-entry events.
create or replace function private.enqueue_outgoing_lead_stage_webhooks()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions, pg_temp
as $$
declare
  v_event_key text;
  v_occurred_at timestamptz;
begin
  if new.stage_id is not distinct from old.stage_id or new.stage_id is null then
    return new;
  end if;

  v_event_key := 'lead-stage:' || new.id::text || ':' || gen_random_uuid()::text;
  v_occurred_at := coalesce(new.stage_entered_at, clock_timestamp());

  insert into private.webhook_delivery_outbox (
    organization_id,
    webhook_id,
    lead_id,
    event_type,
    event_key,
    payload
  )
  select
    new.organization_id,
    webhook.id,
    new.id,
    'lead.stage_changed',
    v_event_key,
    jsonb_build_object(
      'id', v_event_key,
      'type', 'lead.stage_changed',
      'occurred_at', to_char(
        v_occurred_at at time zone 'UTC',
        'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'
      ),
      'data', jsonb_strip_nulls(jsonb_build_object(
        'lead', jsonb_strip_nulls(jsonb_build_object(
          'id', new.id,
          'name', left(new.name, 180),
          'email', left(new.email, 320),
          'phone', left(new.phone, 32),
          'source', left(new.source, 100),
          'deal_status', new.deal_status
        )),
        'pipeline', (
          select jsonb_build_object('id', pipeline.id, 'name', left(pipeline.name, 180))
          from public.pipelines pipeline
          where pipeline.id = new.pipeline_id
            and pipeline.organization_id = new.organization_id
        ),
        'from_stage', (
          select jsonb_build_object('id', stage.id, 'name', left(stage.name, 180))
          from public.stages stage
          where stage.id = old.stage_id
            and stage.organization_id = new.organization_id
        ),
        'to_stage', (
          select jsonb_build_object(
            'id', stage.id,
            'name', left(stage.name, 180),
            'is_won', coalesce(stage.is_won, false),
            'is_lost', coalesce(stage.is_lost, false)
          )
          from public.stages stage
          where stage.id = new.stage_id
            and stage.organization_id = new.organization_id
        ),
        'assigned_user', (
          select jsonb_build_object('id', assignee.id, 'name', left(assignee.name, 180))
          from public.users assignee
          where assignee.id = new.assigned_user_id
        )
      ))
    )
  from public.webhooks_integrations webhook
  join public.organizations organization
    on organization.id = webhook.organization_id
   and coalesce(organization.is_active, true) = true
  where webhook.organization_id = new.organization_id
    and webhook.type = 'outgoing'
    and webhook.is_active = true
    and webhook.webhook_url is not null
    and 'lead.stage_changed' = any(webhook.trigger_events)
    and exists (
      select 1
      from public.organization_modules module
      where module.organization_id = new.organization_id
        and lower(trim(module.module_name)) = 'webhooks'
        and coalesce(module.is_enabled, false) = true
    )
    and (
      (lower(trim(organization.subscription_type)) = 'free'
        and lower(trim(organization.subscription_status)) = 'active')
      or (lower(trim(organization.subscription_type)) = 'trial'
        and lower(trim(organization.subscription_status)) = 'trial'
        and organization.trial_ends_at > clock_timestamp())
      or (lower(trim(organization.subscription_type)) = 'paid' and (
        lower(trim(organization.subscription_status)) = 'active'
        or (lower(trim(organization.subscription_status)) in ('overdue', 'past_due')
          and organization.billing_grace_until > clock_timestamp())
      ))
    )
  on conflict (webhook_id, event_key) do nothing;

  return new;
end;
$$;

revoke all on function private.enqueue_outgoing_lead_stage_webhooks()
  from public, anon, authenticated, service_role;

drop trigger if exists zz_enqueue_outgoing_lead_stage_webhooks
  on public.leads;

create trigger zz_enqueue_outgoing_lead_stage_webhooks
after update of stage_id
on public.leads
for each row
execute function private.enqueue_outgoing_lead_stage_webhooks();

comment on function private.enqueue_outgoing_lead_stage_webhooks() is
  'Transactionally fans lead stage changes into the tenant webhook outbox (event lead.stage_changed).';
