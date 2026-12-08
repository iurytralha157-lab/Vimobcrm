begin;
set local lock_timeout = '5s';

create table private.contract_document_storage_intents (
  id uuid primary key default pg_catalog.gen_random_uuid(),
  organization_id uuid not null,
  contract_id uuid not null,
  object_path text not null,
  operation text not null check (operation in ('upload', 'delete')),
  created_at timestamptz not null default pg_catalog.now(),
  lease_until timestamptz not null default (pg_catalog.now() + interval '15 minutes'),
  completed_at timestamptz,
  check (pg_catalog.split_part(object_path, '/', 1) = organization_id::text),
  check (pg_catalog.split_part(object_path, '/', 2) = contract_id::text)
);

create index contract_document_intents_preview_idx
on private.contract_document_storage_intents (organization_id, lease_until, id)
where completed_at is null;

alter table private.contract_document_storage_intents enable row level security;
revoke all on private.contract_document_storage_intents from public, anon, authenticated;
grant select, insert, update on private.contract_document_storage_intents to service_role;

drop policy if exists contract_docs_select on storage.objects;
drop policy if exists contract_docs_insert on storage.objects;
drop policy if exists contract_docs_delete on storage.objects;

revoke insert, update, delete, truncate, references, trigger on public.contracts
  from public, anon, authenticated;

-- Table revocation does not remove independent column grants.
do $columns$
declare column_list text;
begin
  select string_agg(format('%I', attname), ', ' order by attnum) into column_list
  from pg_catalog.pg_attribute
  where attrelid = 'public.contracts'::regclass and attnum > 0 and not attisdropped;
  execute format('revoke insert (%1$s), update (%1$s), references (%1$s) on table public.contracts from public, anon, authenticated', column_list);
end
$columns$;

create function private.preview_contract_document_storage_intents(p_organization_id uuid, p_limit integer default 100)
returns table (intent_id uuid, object_fingerprint text, operation text, disposition text)
language sql stable security invoker
set search_path = ''
as $preview$
  with pending as (
    select i.*
    from private.contract_document_storage_intents i
    where i.organization_id = p_organization_id
      and i.completed_at is null and i.lease_until <= pg_catalog.now()
    order by i.lease_until, i.id
    limit least(greatest(coalesce(p_limit, 100), 1), 500)
  )
  select i.id,
         pg_catalog.encode(pg_catalog.sha256(pg_catalog.convert_to(i.object_path, 'UTF8')), 'hex'),
         i.operation,
         case
           when exists (
             select 1 from public.contracts c
             cross join lateral pg_catalog.jsonb_array_elements(
               case when pg_catalog.jsonb_typeof(c.attachments) = 'array' then c.attachments else '[]'::jsonb end
             ) attachment
             where c.organization_id = i.organization_id and c.id = i.contract_id
               and attachment->>'path' = i.object_path
           ) then 'preserve_reference'
           when exists (
             select 1 from storage.objects o where o.bucket_id = 'contract-documents' and o.name = i.object_path
           ) then 'verify_unreferenced_object'
           else 'no_reference_or_object_metadata'
         end
  from pending i
$preview$;

revoke all on function private.preview_contract_document_storage_intents(uuid, integer) from public, anon, authenticated;
grant execute on function private.preview_contract_document_storage_intents(uuid, integer) to service_role;

commit;
