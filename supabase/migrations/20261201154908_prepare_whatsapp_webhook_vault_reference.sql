-- Additive preparation only. No backfill, plaintext removal or runtime cutover.
create table private.whatsapp_webhook_token_vault_refs (
  session_id uuid primary key references public.whatsapp_sessions (id) on delete cascade,
  organization_id uuid not null,
  secret_ref uuid not null unique,
  staged_at timestamptz not null default now()
);

alter table private.whatsapp_webhook_token_vault_refs enable row level security;
revoke all on table private.whatsapp_webhook_token_vault_refs from public, anon, authenticated, service_role;

comment on table private.whatsapp_webhook_token_vault_refs is
  'Operator-only shadow references for inbound Evolution Go webhook credentials. Runtime continues to use its existing source until all callback paths are compatible.';

create function private.preview_whatsapp_webhook_token_vault(p_organization_id uuid, p_session_id uuid)
returns text language plpgsql stable set search_path = pg_catalog
as $function$
declare
  settings jsonb;
  legacy_token text;
  staged private.whatsapp_webhook_token_vault_refs%rowtype;
  protected_token text;
begin
  select session.advanced_settings into settings
  from public.whatsapp_sessions session
  where session.id = p_session_id and session.organization_id = p_organization_id
    and session.provider = 'evolution_go' and coalesce(session.is_active, true)
    and session.status not in ('deleted', 'disabled');

  if not found then
    return 'session_unavailable';
  end if;

  legacy_token := settings->>'webhook_token';
  if jsonb_typeof(settings->'webhook_token') is distinct from 'string'
    or nullif(btrim(legacy_token), '') is null or legacy_token <> btrim(legacy_token) then
    return 'legacy_token_invalid';
  end if;

  if coalesce(settings->>'webhook_url', '') ~* '([?&])(webhook_token|apikey|token)=' then
    return 'legacy_callback_contains_credential';
  end if;

  if to_regclass('vault.decrypted_secrets') is null
    or to_regprocedure('vault.create_secret(text,text,text,uuid)') is null then
    return 'vault_unavailable';
  end if;

  select ref.* into staged from private.whatsapp_webhook_token_vault_refs ref
  where ref.session_id = p_session_id;
  if not found then
    return 'eligible';
  end if;
  if staged.organization_id <> p_organization_id then
    return 'staged_scope_changed';
  end if;

  select secret.decrypted_secret into protected_token from vault.decrypted_secrets secret
  where secret.id = staged.secret_ref;

  return case
    when protected_token is null then 'staged_secret_missing'
    when protected_token = legacy_token then 'staged_match'
    else 'staged_drift'
  end;
end;
$function$;

create function private.stage_whatsapp_webhook_token_vault(p_organization_id uuid, p_session_id uuid)
returns text language plpgsql volatile set search_path = pg_catalog
as $function$
declare
  legacy_token text;
  preflight text;
  ref uuid;
begin
  -- Serialize with legacy writers and with concurrent staging of the same session.
  select session.advanced_settings->>'webhook_token' into legacy_token
  from public.whatsapp_sessions session
  where session.id = p_session_id and session.organization_id = p_organization_id
    and session.provider = 'evolution_go' and coalesce(session.is_active, true)
    and session.status not in ('deleted', 'disabled')
  for update;
  if not found then
    return 'session_unavailable';
  end if;

  preflight := private.preview_whatsapp_webhook_token_vault(p_organization_id, p_session_id);
  if preflight <> 'eligible' then
    return preflight;
  end if;

  ref := vault.create_secret(legacy_token, null, 'Prepared inbound WhatsApp webhook credential');
  insert into private.whatsapp_webhook_token_vault_refs (session_id, organization_id, secret_ref)
  values (p_session_id, p_organization_id, ref);
  return 'staged_match';
end;
$function$;

revoke all on function private.preview_whatsapp_webhook_token_vault(uuid, uuid),
  private.stage_whatsapp_webhook_token_vault(uuid, uuid)
from public, anon, authenticated, service_role;
