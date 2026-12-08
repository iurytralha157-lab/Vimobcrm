begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $preflight$
begin
  if pg_catalog.to_regprocedure('private.has_active_user_activity_auth_session()') is null
     or not pg_catalog.has_function_privilege(
       'authenticated',
       'private.has_active_user_activity_auth_session()',
       'execute'
     )
     or (
       select count(*)
       from pg_catalog.pg_class
       where oid in ('public.organization_modules'::regclass, 'public.push_tokens'::regclass)
         and relrowsecurity
     ) <> 2
  then
    raise exception 'module_push_session_preflight_failed: expected RLS and session helper are required';
  end if;
end;
$preflight$;

-- Preserve compatible authenticated reads, including dependent policies, and
-- keep the existing row/tenant checks and server grants. The presence helper
-- checks the Auth session in JWT claims, not the browser activity visit ID.
create policy organization_modules_require_active_auth_session
on public.organization_modules as restrictive for select to authenticated
using ((select private.has_active_user_activity_auth_session()));

create policy push_tokens_require_active_auth_session
on public.push_tokens as restrictive for select to authenticated
using ((select private.has_active_user_activity_auth_session()));

commit;
