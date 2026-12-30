\set ON_ERROR_STOP on

-- Generated PDFs are retained in a private, organization-scoped archive.
select id as archive_test_org
from public.organizations where slug = 'pactora-test-org' \gset
select gen_random_uuid() as archive_test_document \gset
select gen_random_uuid() as archive_test_generation \gset
select gen_random_uuid() as archive_test_object \gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

insert into public.organization_generated_documents (
  id, organization_id, sales_document_id, generated_by, document_number,
  template_category, template_id, storage_path, filename, size_bytes, sha256
) values (
  :'archive_test_generation', :'archive_test_org', :'archive_test_document',
  auth.uid(), 'FAC-ARCHIVE-001', 'invoice', 'default',
  :'archive_test_org' || '/' || :'archive_test_document' || '/' || :'archive_test_object' || '.pdf',
  'FAC-ARCHIVE-001.pdf', 1024, repeat('a',64)
);

select 1 / case when has_table_privilege('authenticated','public.organization_generated_documents','select')
  and has_table_privilege('authenticated','public.organization_generated_documents','insert')
  and not has_table_privilege('authenticated','public.organization_generated_documents','update')
  and not has_table_privilege('authenticated','public.organization_generated_documents','delete')
then 1 else 0 end;

-- A member of the same organization can read the archive, but cannot rewrite it.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_generated_documents
where id = :'archive_test_generation' and organization_id = :'archive_test_org';

-- An outsider cannot read or add a record to another organization's archive.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select set_config('pactora.test.archive_org', :'archive_test_org', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.organization_generated_documents
where id = :'archive_test_generation';

do $archive_test$
begin
  begin
    insert into public.organization_generated_documents (
      organization_id, sales_document_id, generated_by, document_number,
      template_category, template_id, storage_path, filename, size_bytes, sha256
    ) values (
      current_setting('pactora.test.archive_org')::uuid,
      gen_random_uuid(), auth.uid(), 'OUTSIDER-001', 'invoice', 'default',
      current_setting('pactora.test.archive_org') || '/' || gen_random_uuid()::text || '/' || gen_random_uuid()::text || '.pdf',
      'outsider.pdf', 1024, repeat('b',64)
    );
    raise exception 'An outsider inserted a generated document archive record';
  exception when insufficient_privilege then null;
  end;
end;
$archive_test$;

-- A malformed digest is rejected even for a valid organization member.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select set_config('pactora.test.archive_org', :'archive_test_org', false);
do $archive_test$
begin
  begin
    insert into public.organization_generated_documents (
      organization_id, sales_document_id, generated_by, document_number,
      template_category, template_id, storage_path, filename, size_bytes, sha256
    ) values (
      current_setting('pactora.test.archive_org')::uuid, gen_random_uuid(), auth.uid(),
      'BAD-CHECKSUM', 'invoice', 'default',
      current_setting('pactora.test.archive_org') || '/' || gen_random_uuid()::text || '/' || gen_random_uuid()::text || '.pdf',
      'bad.pdf', 1024, 'not-a-digest'
    );
    raise exception 'A malformed generated PDF digest was accepted';
  exception when check_violation then null;
  end;
end;
$archive_test$;

reset role;
delete from public.organization_generated_documents where id = :'archive_test_generation';
