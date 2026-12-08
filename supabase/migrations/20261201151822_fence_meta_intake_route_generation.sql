begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

alter table public.meta_integrations
  add column route_revision bigint not null default 1;
alter table public.meta_form_configs
  add column route_revision bigint not null default 1;

create function private.bump_meta_intake_route_revision()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  changed boolean;
begin
  if tg_table_name = 'meta_integrations' then
    changed := row(old.organization_id, old.page_id, old.is_connected,
      old.access_token, old.access_token_secret_ref, old.token_status, old.token_expires_at, old.pipeline_id, old.stage_id,
      old.assigned_user_id, old.default_status, old.field_mapping)
      is distinct from
      row(new.organization_id, new.page_id, new.is_connected,
      new.access_token, new.access_token_secret_ref, new.token_status, new.token_expires_at, new.pipeline_id, new.stage_id,
      new.assigned_user_id, new.default_status, new.field_mapping);
  else
    changed := row(old.organization_id, old.integration_id, old.form_id, old.is_active,
      old.pipeline_id, old.stage_id, old.assigned_user_id, old.default_status,
      old.round_robin_id, old.property_id, old.purpose, old.source, old.source_details,
      old.default_values, old.auto_tags, old.field_mapping, old.custom_fields_config)
      is distinct from
      row(new.organization_id, new.integration_id, new.form_id, new.is_active,
      new.pipeline_id, new.stage_id, new.assigned_user_id, new.default_status,
      new.round_robin_id, new.property_id, new.purpose, new.source, new.source_details,
      new.default_values, new.auto_tags, new.field_mapping, new.custom_fields_config);
  end if;

  new.route_revision := old.route_revision + case when changed then 1 else 0 end;
  return new;
end;
$$;

revoke all on function private.bump_meta_intake_route_revision()
  from public, anon, authenticated;

create trigger fence_meta_intake_integration_revision
  before update on public.meta_integrations
  for each row execute function private.bump_meta_intake_route_revision();
create trigger fence_meta_intake_form_revision
  before update on public.meta_form_configs
  for each row execute function private.bump_meta_intake_route_revision();

comment on column public.meta_integrations.route_revision is
  'Monotonic generation of the Meta page and contact-routing configuration.';
comment on column public.meta_form_configs.route_revision is
  'Monotonic generation of the Meta form and contact-routing configuration.';

commit;
