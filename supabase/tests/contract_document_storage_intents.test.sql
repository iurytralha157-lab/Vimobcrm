begin;
create extension if not exists pgtap with schema extensions;
set local search_path = public, extensions;
select plan(21);

insert into public.organizations(id, name, slug)
values ('f0180000-0000-4000-8000-000000000001', 'Test document intents', 'p18-documents') on conflict (id) do nothing;
insert into public.contracts(id, organization_id, attachments)
values ('f0180000-0000-4000-8000-000000000003', 'f0180000-0000-4000-8000-000000000001', '[{"path":"f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/linked.pdf"}]'::jsonb);
insert into storage.buckets(id, name, public) values ('contract-documents', 'contract-documents', false)
on conflict (id) do nothing;
insert into storage.objects(bucket_id, name) values ('contract-documents','f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/orphan.pdf');

insert into private.contract_document_storage_intents(organization_id, contract_id, object_path, operation, lease_until, completed_at) values
 ('f0180000-0000-4000-8000-000000000001', 'f0180000-0000-4000-8000-000000000003', 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/linked.pdf', 'upload', now() - interval '1 minute', null),
 ('f0180000-0000-4000-8000-000000000001', 'f0180000-0000-4000-8000-000000000003', 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/orphan.pdf', 'delete', now() - interval '1 minute', null),
 ('f0180000-0000-4000-8000-000000000001', 'f0180000-0000-4000-8000-000000000003', 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/missing.pdf', 'upload', now() - interval '1 minute', null),
 ('f0180000-0000-4000-8000-000000000001', 'f0180000-0000-4000-8000-000000000003', 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/still-running.pdf', 'upload', now() + interval '1 minute', null),
 ('f0180000-0000-4000-8000-000000000001', 'f0180000-0000-4000-8000-000000000003', 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/completed.pdf', 'delete', now() - interval '1 minute', now());

select ok(not has_table_privilege('anon', 'private.contract_document_storage_intents', 'select'), 'anon cannot read the durable intents');
select ok(not has_function_privilege('authenticated', 'private.preview_contract_document_storage_intents(uuid,integer)', 'execute'), 'authenticated cannot call the preview');
select is((select count(*)::int from private.preview_contract_document_storage_intents('f0180000-0000-4000-8000-000000000001')), 3, 'preview excludes a live lease and completed work');
select is((select count(*)::int from private.preview_contract_document_storage_intents('f0180000-0000-4000-8000-000000000002')), 0, 'preview is bound to the requested organization');
select is((select count(*)::int from private.preview_contract_document_storage_intents('f0180000-0000-4000-8000-000000000001') where disposition = 'preserve_reference'), 1, 'existing valid attachment reference gates cleanup');
select is((select count(*)::int from private.preview_contract_document_storage_intents('f0180000-0000-4000-8000-000000000001') where disposition = 'verify_unreferenced_object'), 1, 'metadata-only orphan is reported for verification');
select is((select count(*)::int from private.preview_contract_document_storage_intents('f0180000-0000-4000-8000-000000000001') where disposition = 'no_reference_or_object_metadata'), 1, 'missing object metadata remains distinguishable');
select is((select count(*)::int from private.contract_document_storage_intents where organization_id = 'f0180000-0000-4000-8000-000000000001'), 5, 'repeating preview retains all intents');

select is(
  (select count(*)::int from pg_catalog.pg_policies where schemaname = 'storage' and tablename = 'objects'
    and policyname in ('contract_docs_select', 'contract_docs_insert', 'contract_docs_delete')),
  0, 'legacy browser policies are absent'
);
set local role authenticated;
select is(
  (select count(*)::int from storage.objects where bucket_id = 'contract-documents' and name like '%/orphan.pdf'),
  0, 'browser access to contract document metadata is blocked'
);
select throws_ok(
  $$insert into storage.objects(bucket_id, name) values ('contract-documents', 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/browser.pdf')$$,
  '42501', null, 'browser cannot insert contract documents'
);
select lives_ok(
  $$delete from storage.objects where bucket_id = 'contract-documents' and name = 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/orphan.pdf'$$,
  'browser delete can target only visible rows'
);
set local role service_role;
select is(
  (select count(*)::int from private.preview_contract_document_storage_intents('f0180000-0000-4000-8000-000000000001')),
  3, 'operator preview can still classify the private objects'
);
select is(
  (select count(*)::int from storage.objects where bucket_id = 'contract-documents' and name = 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/orphan.pdf'),
  1, 'service role still reads the record and browser delete left it intact'
);
select lives_ok(
  $$insert into storage.objects(bucket_id, name) values ('contract-documents', 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/service.pdf')$$,
  'service role still inserts contract documents'
);
select results_eq(
  $$delete from storage.objects where bucket_id = 'contract-documents' and name = 'f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/service.pdf' returning name$$,
  $$values ('f0180000-0000-4000-8000-000000000001/f0180000-0000-4000-8000-000000000003/service.pdf'::text)$$,
  'service role still deletes contract documents'
);
reset role;

select ok(has_table_privilege('authenticated', 'public.contracts', 'SELECT'),
  'authenticated contract read grant and existing RLS remain available');
select ok(not has_table_privilege('authenticated', 'public.contracts', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'),
  'authenticated contract mutations require the Go boundary');
select ok(not has_table_privilege('anon', 'public.contracts', 'INSERT, UPDATE, DELETE, TRUNCATE, REFERENCES, TRIGGER'),
  'anon cannot mutate contracts');
select ok(
  not has_any_column_privilege('authenticated', 'public.contracts', 'INSERT, UPDATE, REFERENCES')
    and not has_any_column_privilege('anon', 'public.contracts', 'INSERT, UPDATE, REFERENCES'),
  'independent column grants cannot bypass the Go boundary'
);
select ok(
  has_table_privilege('service_role', 'public.contracts', 'INSERT')
    and has_table_privilege('service_role', 'public.contracts', 'UPDATE')
    and has_table_privilege('service_role', 'public.contracts', 'DELETE'),
  'service role retains the required contract mutations'
);

select * from finish();
rollback;
