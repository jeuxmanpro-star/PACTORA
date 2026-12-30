\set ON_ERROR_STOP on

select id as restore_test_org from public.organizations where slug = 'pactora-test-org' \gset
select gen_random_uuid() as restore_test_document \gset
select gen_random_uuid() as restore_source_version \gset
select gen_random_uuid() as restore_latest_version \gset
select gen_random_uuid() as restore_new_version \gset
select set_config('pactora.test.restore_doc', :'restore_test_document', false);
select set_config('pactora.test.restore_org', :'restore_test_org', false);
select set_config('pactora.test.restore_source', :'restore_source_version', false);
select set_config('pactora.test.restore_latest', :'restore_latest_version', false);
select set_config('pactora.test.restore_new', :'restore_new_version', false);

-- The fixture is created by the trusted test role; the application RPC is tested below.
insert into public.documents (id, organization_id, title, document_type, created_by)
values (
  :'restore_test_document', :'restore_test_org', 'DOCX restoration integration fixture',
  'other', '10000000-0000-4000-8000-000000000001'
);
insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  :'restore_source_version', :'restore_test_document', :'restore_test_org', 1,
  :'restore_test_org' || '/' || :'restore_test_document' || '/' || :'restore_source_version' || '/historique.docx',
  'historique.docx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  128, repeat('a', 64), '10000000-0000-4000-8000-000000000001'
);
insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  :'restore_latest_version', :'restore_test_document', :'restore_test_org', 2,
  :'restore_test_org' || '/' || :'restore_test_document' || '/' || :'restore_latest_version' || '/courante.docx',
  'courante.docx',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  130, repeat('b', 64), '10000000-0000-4000-8000-000000000001'
);


select 1 / case when
  has_function_privilege('authenticated', 'public.register_docx_document_restore_atomic(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text)', 'EXECUTE')
  and not has_function_privilege('anon', 'public.register_docx_document_restore_atomic(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text)', 'EXECUTE')
then 1 else 0 end;

-- A regular active member can restore, but the RPC must create a new version and retain provenance.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select * from public.register_docx_document_restore_atomic(
  :'restore_test_document',
  :'restore_test_org',
  :'restore_source_version',
  :'restore_latest_version',
  :'restore_new_version',
  :'restore_test_org' || '/' || :'restore_test_document' || '/' || :'restore_new_version' || '/historique.docx',
  'historique.docx',
  128,
  repeat('a', 64)
);

select 1 / case when count(*) = 1
  and min(version_number) = 3
  and min(restored_from_version_id::text) = :'restore_source_version'
then 1 else 0 end
from public.document_versions
where id = :'restore_new_version'
  and document_id = :'restore_test_document';

select 1 / case when count(*) = 1
  and min(action) = 'document.version_restored'
  and min(metadata->>'restored_from_version_id') = :'restore_source_version'
then 1 else 0 end
from public.audit_logs
where entity_id = :'restore_test_document'
  and action = 'document.version_restored';

-- Optimistic concurrency: a stale expected version must not create a third revision.
do $restore_stale$
begin
  begin
    perform * from public.register_docx_document_restore_atomic(
      current_setting('pactora.test.restore_doc')::uuid,
      current_setting('pactora.test.restore_org')::uuid,
      current_setting('pactora.test.restore_source')::uuid,
      current_setting('pactora.test.restore_source')::uuid,
      gen_random_uuid(),
      current_setting('pactora.test.restore_org') || '/' ||
        current_setting('pactora.test.restore_doc') || '/' ||
        gen_random_uuid()::text || '/historique.docx',
      'historique.docx', 128, repeat('a', 64)
    );
    raise exception 'A stale DOCX restore unexpectedly succeeded';
  exception when serialization_failure then null;
  end;
end;
$restore_stale$;

-- Read-only viewers cannot invoke the restore operation.
reset role;
update public.organization_memberships set role = 'viewer'
where organization_id = :'restore_test_org'
  and user_id = '20000000-0000-4000-8000-000000000002';
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $restore_viewer$
begin
  begin
    perform * from public.register_docx_document_restore_atomic(
      current_setting('pactora.test.restore_doc')::uuid,
      current_setting('pactora.test.restore_org')::uuid,
      current_setting('pactora.test.restore_source')::uuid,
      current_setting('pactora.test.restore_new')::uuid,
      current_setting('pactora.test.restore_new')::uuid,
      current_setting('pactora.test.restore_org') || '/' ||
        current_setting('pactora.test.restore_doc') || '/' ||
        current_setting('pactora.test.restore_new') || '/historique.docx',
      'historique.docx', 128, repeat('a', 64)
    );
    raise exception 'A viewer unexpectedly restored a DOCX version';
  exception when insufficient_privilege then null;
  end;
end;
$restore_viewer$;

reset role;
\echo "DOCX restoration, optimistic concurrency, provenance and audit assertions passed."
