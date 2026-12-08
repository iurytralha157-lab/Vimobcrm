begin;

set local lock_timeout = '5s';
set local statement_timeout = '30s';

-- The Go API owns domain verification and visitor-facing site projections.
-- Keep the legacy RPC callable only by the internal roles during rollout.
revoke execute on function public.resolve_site_domain(text) from public, anon, authenticated;

-- Remove any column grants in addition to the historical table-level grants.
do $column_privileges$
declare site_column name;
begin
  for site_column in
    select attname
    from pg_catalog.pg_attribute
    where attrelid = 'public.organization_sites'::regclass
      and attnum > 0 and not attisdropped and attacl is not null
  loop
    execute format(
      'revoke select (%1$I), insert (%1$I), update (%1$I), references (%1$I) on table public.organization_sites from public, anon, authenticated',
      site_column
    );
  end loop;
end;
$column_privileges$;

revoke all on table public.organization_sites from public, anon, authenticated;

commit;
