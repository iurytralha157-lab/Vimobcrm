begin;

create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions, pg_catalog;
select plan(19);

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, email_change, email_change_token_new, recovery_token)
values ('00000000-0000-0000-0000-000000000000', '45141000-0000-4000-8000-000000000001',
  'authenticated', 'authenticated', 'wa-vault-fixture@example.test', '', now(), '{}', '{}',
  now(), now(), '', '', '', '');

insert into public.organizations (id, name, slug, is_active) values
  ('45142000-0000-4000-8000-000000000001', 'P14 Org A', 'p14-vault-org-a', true),
  ('45142000-0000-4000-8000-000000000002', 'P14 Org B', 'p14-vault-org-b', true);

insert into public.users (id, organization_id, name, email, role, is_active)
values ('45141000-0000-4000-8000-000000000001', '45142000-0000-4000-8000-000000000001',
  'P14 fixture', 'wa-vault-fixture@example.test', 'admin', true)
on conflict (id) do update set organization_id = excluded.organization_id, role = excluded.role, is_active = true;

create temporary table p14_scopes (label text primary key, org_id uuid not null, session_id uuid not null) on commit drop;
insert into p14_scopes values
  ('active', '45142000-0000-4000-8000-000000000001', '45145000-0000-4000-8000-000000000001'),
  ('foreign', '45142000-0000-4000-8000-000000000002', '45145000-0000-4000-8000-000000000001'),
  ('invalid', '45142000-0000-4000-8000-000000000001', '45145000-0000-4000-8000-000000000002'),
  ('inactive', '45142000-0000-4000-8000-000000000001', '45145000-0000-4000-8000-000000000003');

insert into public.whatsapp_sessions (id, organization_id, owner_user_id, instance_name, provider, status, is_active, advanced_settings)
select session_id, org_id, '45141000-0000-4000-8000-000000000001', 'p14-vault-' || label,
  'evolution_go', 'connected', label <> 'inactive',
  case when label = 'invalid' then '{"webhook_token":123}'::jsonb
    else '{"webhook_token":"p14-fixture-original","webhook_url":"https://callback.example.test/webhook","keep":true}'::jsonb end
from p14_scopes where label <> 'foreign';

select ok(not has_function_privilege('anon', 'private.preview_whatsapp_webhook_token_vault(uuid,uuid)', 'execute')
  and not has_function_privilege('authenticated', 'private.stage_whatsapp_webhook_token_vault(uuid,uuid)', 'execute'),
  'browser roles cannot execute either preparation operation');
select ok(not has_function_privilege('service_role', 'private.preview_whatsapp_webhook_token_vault(uuid,uuid)', 'execute')
  and not has_function_privilege('service_role', 'private.stage_whatsapp_webhook_token_vault(uuid,uuid)', 'execute'),
  'runtime service role cannot stage or inspect operator-only references');
select ok(not has_table_privilege('anon', 'private.whatsapp_webhook_token_vault_refs', 'select')
  and not has_table_privilege('authenticated', 'private.whatsapp_webhook_token_vault_refs', 'select')
  and not has_table_privilege('service_role', 'private.whatsapp_webhook_token_vault_refs', 'select'),
  'shadow references do not add any browser or service grants');

select is(private.preview_whatsapp_webhook_token_vault(org_id, session_id), 'session_unavailable', 'foreign session preview denied')
from p14_scopes where label = 'foreign';
select is(private.stage_whatsapp_webhook_token_vault(org_id, session_id), 'session_unavailable', 'foreign session staging denied')
from p14_scopes where label = 'foreign';
select is(private.stage_whatsapp_webhook_token_vault(org_id, session_id), 'legacy_token_invalid', 'nonstrings cannot become usable credentials')
from p14_scopes where label = 'invalid';
select is(private.stage_whatsapp_webhook_token_vault(org_id, session_id), 'session_unavailable', 'inactive session staging denied')
from p14_scopes where label = 'inactive';
select is(private.preview_whatsapp_webhook_token_vault(org_id, session_id), 'eligible', 'tokenless live session eligible')
from p14_scopes where label = 'active';
select is(count(*), 0::bigint, 'migration and preview never stage credentials')
from private.whatsapp_webhook_token_vault_refs where session_id in (select session_id from p14_scopes);
select is(private.stage_whatsapp_webhook_token_vault(org_id, session_id), 'staged_match', 'explicit preparation creates a matching protected copy')
from p14_scopes where label = 'active';
select is(private.preview_whatsapp_webhook_token_vault(org_id, session_id), 'staged_match', 'matching reference is visible through preflight status')
from p14_scopes where label = 'active';
select is(private.stage_whatsapp_webhook_token_vault(org_id, session_id), 'staged_match', 'repeated staging reuses the reference')
from p14_scopes where label = 'active';
select is(count(*), 1::bigint, 'staging is scoped and idempotent')
from private.whatsapp_webhook_token_vault_refs where session_id in (select session_id from p14_scopes);
select ok(coalesce((select secret.secret <> 'p14-fixture-original' from vault.secrets secret
  join private.whatsapp_webhook_token_vault_refs ref on ref.secret_ref = secret.id
  join p14_scopes scope on scope.session_id = ref.session_id and scope.label = 'active'), false), 'Vault stores ciphertext');
select ok(coalesce((select secret.decrypted_secret = 'p14-fixture-original' from vault.decrypted_secrets secret
  join private.whatsapp_webhook_token_vault_refs ref on ref.secret_ref = secret.id
  join p14_scopes scope on scope.session_id = ref.session_id and scope.label = 'active'), false), 'Vault decrypts the original credential');
select ok(coalesce((select session.advanced_settings =
  '{"webhook_token":"p14-fixture-original","webhook_url":"https://callback.example.test/webhook","keep":true}'::jsonb
  from public.whatsapp_sessions session join p14_scopes scope on session.id = scope.session_id and scope.label = 'active'), false),
  'preparation preserves settings for legacy workers and the Edge bridge');

update public.whatsapp_sessions set advanced_settings = advanced_settings || '{"webhook_token":"p14-fixture-next"}'::jsonb
where id = (select session_id from p14_scopes where label = 'active');
select is(private.preview_whatsapp_webhook_token_vault(org_id, session_id), 'staged_drift', 'legacy writer drift is visible')
from p14_scopes where label = 'active';
select is(private.stage_whatsapp_webhook_token_vault(org_id, session_id), 'staged_drift', 'drift does not rotate or overwrite')
from p14_scopes where label = 'active';
select ok(coalesce((select secret.decrypted_secret = 'p14-fixture-original' from vault.decrypted_secrets secret
  join private.whatsapp_webhook_token_vault_refs ref on ref.secret_ref = secret.id
  join p14_scopes scope on scope.session_id = ref.session_id and scope.label = 'active'), false), 'prepared value survives drift unchanged');

select * from finish();
rollback;
