begin;

create extension if not exists pgtap with schema extensions;
select plan(8);

select ok(
  not has_function_privilege(client_role, 'public.resolve_site_domain(text)', 'EXECUTE'),
  client_role || ' cannot execute the legacy domain resolver'
)
from unnest(array['anon', 'authenticated']::name[]) as clients(client_role);

select ok(
  not has_table_privilege(client_role, 'public.organization_sites', 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
    and not has_any_column_privilege(client_role, 'public.organization_sites', 'SELECT,INSERT,UPDATE,REFERENCES'),
  client_role || ' has no direct organization site privileges'
)
from unnest(array['anon', 'authenticated']::name[]) as clients(client_role);

select ok(
  has_function_privilege('service_role', 'public.resolve_site_domain(text)', 'EXECUTE'),
  'service role retains the rollout-compatible legacy resolver privilege'
);

select ok(
  has_table_privilege('service_role', 'public.organization_sites', 'SELECT')
    and has_table_privilege('service_role', 'public.organization_sites', 'INSERT')
    and has_table_privilege('service_role', 'public.organization_sites', 'UPDATE')
    and has_table_privilege('service_role', 'public.organization_sites', 'DELETE'),
  'service role retains direct site access'
);

insert into public.organizations (id, name, slug, is_active)
values ('ab120202-0000-4000-8000-000000000001', 'Site domain ACL fixture', 'site-domain-acl-fixture', true);

insert into public.organization_sites (organization_id, subdomain, is_active)
values ('ab120202-0000-4000-8000-000000000001', 'site-domain-acl-fixture', true);

set local role anon;
select ok(
  private.can_track_public_site('ab120202-0000-4000-8000-000000000001'::uuid),
  'anonymous tracking guard still allows an active site'
);

select ok(
  not private.can_track_public_site('ab120202-0000-4000-8000-000000000002'::uuid),
  'anonymous tracking guard still rejects a missing site'
);
reset role;

select * from finish();
rollback;
