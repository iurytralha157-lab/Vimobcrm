-- Historical Meta receipts may contain submissions for several organizations.
-- Lead RLS still governs row visibility, while the canonical API projects the
-- protected JSON for authorized consumers. Preserve existing typed reads and
-- leave historical data untouched.
begin;
set local lock_timeout = '5s';
set local statement_timeout = '30s';

do $migration$
declare
  target record;
  all_columns text;
  readable_columns text;
  readable_names text[];
begin
  for target in
    select * from (values
      ('public.leads'::regclass, array['metadata']::text[]),
      ('public.lead_meta'::regclass, array['payload', 'raw_payload']::text[])
    ) as tables(relation, protected_columns)
  loop
    if not exists (
      select 1 from pg_catalog.pg_class
      where oid = target.relation and relkind = 'r' and relrowsecurity
    ) or exists (
      select 1 from unnest(target.protected_columns) as protected(name)
      where not exists (
        select 1 from pg_catalog.pg_attribute
        where attrelid = target.relation and attname = protected.name
          and attnum > 0 and not attisdropped and atttypid = 'pg_catalog.jsonb'::regtype
      )
    ) or not pg_catalog.has_table_privilege('service_role', target.relation, 'SELECT') then
      raise exception 'meta_receipt_projection_preflight_failed: %', target.relation;
    end if;

    select string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum)
      into all_columns
      from pg_catalog.pg_attribute a
      where a.attrelid = target.relation and a.attnum > 0 and not a.attisdropped;

    select string_agg(pg_catalog.quote_ident(a.attname), ', ' order by a.attnum),
           array_agg(a.attname::text)
      into readable_columns, readable_names
      from pg_catalog.pg_attribute a
      where a.attrelid = target.relation and a.attnum > 0 and not a.attisdropped
        and not (a.attname = any(target.protected_columns))
        and pg_catalog.has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT');

    -- Table SELECT overrides column ACLs. Revoke both before restoring the
    -- columns the authenticated role could already read.
    execute pg_catalog.format('revoke select on table %s from public, anon, authenticated', target.relation);
    execute pg_catalog.format('revoke select (%s) on table %s from public, anon, authenticated', all_columns, target.relation);
    if readable_columns is not null then
      execute pg_catalog.format('grant select (%s) on table %s to authenticated', readable_columns, target.relation);
    end if;

    if pg_catalog.has_table_privilege('authenticated', target.relation, 'SELECT')
      or pg_catalog.has_table_privilege('anon', target.relation, 'SELECT')
      or not pg_catalog.has_table_privilege('service_role', target.relation, 'SELECT')
      or exists (
        select 1 from pg_catalog.pg_attribute a
        where a.attrelid = target.relation and a.attnum > 0 and not a.attisdropped
          and (
            pg_catalog.has_column_privilege('anon', a.attrelid, a.attnum, 'SELECT')
            or pg_catalog.has_column_privilege('authenticated', a.attrelid, a.attnum, 'SELECT')
               is distinct from (a.attname::text = any(coalesce(readable_names, '{}'::text[])))
          )
      ) then
      raise exception 'meta_receipt_projection_postflight_failed: %', target.relation;
    end if;
  end loop;
end
$migration$;

-- Check the deployed Data API and Realtime versions in a canary. Returning a
-- table-wide grant would reopen access to the original receipt copies.
commit;
