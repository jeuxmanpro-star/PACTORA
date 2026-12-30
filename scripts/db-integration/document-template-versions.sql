\set ON_ERROR_STOP on

select id as template_test_org from public.organizations
where slug = 'pactora-test-org' \gset
select set_config('pactora.test.template_org', :'template_test_org', false);

-- Owner creates the first organization-wide administrative template.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

insert into public.organization_document_templates (
  organization_id, category, template_id, template_name, custom_template, updated_by
) values (
  :'template_test_org', 'administrative', 'classic', 'Classic template',
  '{"basePdf":{"width":210,"height":297,"padding":[10,10,10,10]},"schemas":[{"name":"title","type":"text","position":{"x":10,"y":10},"width":100,"height":12}]}'::jsonb,
  auth.uid()
);

-- A real edit snapshots the previous configuration as immutable version 1.
update public.organization_document_templates
set template_id = 'editorial',
    template_name = 'Editorial template',
    custom_template = '{"basePdf":{"width":210,"height":297,"padding":[12,12,12,12]},"schemas":[{"name":"heading","type":"text","position":{"x":12,"y":12},"width":120,"height":14}]}'::jsonb,
    updated_by = auth.uid()
where organization_id = :'template_test_org' and category = 'administrative';

select 1 / case when count(*) = 1
  and min(version) = 1
  and min(template_id) = 'classic'
  and min(template_name) = 'Classic template'
then 1 else 0 end
from public.organization_document_template_versions
where organization_id = :'template_test_org' and category = 'administrative';

-- Identical updates do not create redundant history rows.
update public.organization_document_templates
set template_id = template_id,
    template_name = template_name,
    custom_template = custom_template,
    updated_by = auth.uid()
where organization_id = :'template_test_org' and category = 'administrative';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_document_template_versions
where organization_id = :'template_test_org' and category = 'administrative';

-- A regular organization member can read history but cannot restore it.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.organization_document_template_versions
where organization_id = :'template_test_org' and category = 'administrative';

do $template_restore_denied$
begin
  begin
    perform public.restore_organization_document_template_version(
      current_setting('pactora.test.template_org')::uuid,
      'administrative',
      (select id from public.organization_document_template_versions
       where organization_id = current_setting('pactora.test.template_org')::uuid
         and category = 'administrative' and version = 1)
    );
    raise exception 'A regular member unexpectedly restored a document template';
  exception when insufficient_privilege then null;
  end;
end;
$template_restore_denied$;

-- Outsiders cannot enumerate the organization's version history.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.organization_document_template_versions
where organization_id = :'template_test_org' and category = 'administrative';

-- The owner can restore version 1. The displaced current version is itself snapshotted.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select set_config('pactora.test.template_org', :'template_test_org', false);

select public.restore_organization_document_template_version(
  :'template_test_org',
  'administrative',
  (select id from public.organization_document_template_versions
   where organization_id = :'template_test_org'
     and category = 'administrative' and version = 1)
);

select 1 / case when count(*) = 1
  and min(template_id) = 'classic'
  and min(template_name) = 'Classic template'
then 1 else 0 end
from public.organization_document_templates
where organization_id = :'template_test_org' and category = 'administrative';

select 1 / case when count(*) = 2
  and bool_or(version = 2 and template_id = 'editorial')
then 1 else 0 end
from public.organization_document_template_versions
where organization_id = :'template_test_org' and category = 'administrative';

-- History is append-only for API roles.
do $template_history_immutable$
begin
  begin
    update public.organization_document_template_versions
    set template_name = 'Tampered'
    where organization_id = current_setting('pactora.test.template_org')::uuid
      and category = 'administrative';
    raise exception 'An authenticated owner unexpectedly modified immutable template history';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.organization_document_template_versions
    where organization_id = current_setting('pactora.test.template_org')::uuid
      and category = 'administrative';
    raise exception 'An authenticated owner unexpectedly deleted immutable template history';
  exception when insufficient_privilege then null;
  end;
end;
$template_history_immutable$;

-- Browser roles cannot directly delete the active template; only the privileged
-- maintenance role may exercise the DELETE trigger in this integration scenario.
do $template_delete_denied$
begin
  begin
    delete from public.organization_document_templates
    where organization_id = current_setting('pactora.test.template_org')::uuid
      and category = 'administrative';
    raise exception 'An authenticated owner unexpectedly deleted the active template';
  exception when insufficient_privilege then null;
  end;
end;
$template_delete_denied$;

-- Deleting the active template archives its final configuration as version 3.
-- The privileged maintenance role performs this test-only operation; it is not an application action.
reset role;
delete from public.organization_document_templates
where organization_id = :'template_test_org' and category = 'administrative';

select 1 / case when count(*) = 3
  and bool_or(version = 3 and template_id = 'classic')
then 1 else 0 end
from public.organization_document_template_versions
where organization_id = :'template_test_org' and category = 'administrative';

-- A manager can also restore a version when the active template row was deleted.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.restore_organization_document_template_version(
  :'template_test_org',
  'administrative',
  (select id from public.organization_document_template_versions
   where organization_id = :'template_test_org'
     and category = 'administrative' and version = 1)
);
select 1 / case when count(*) = 1
  and min(template_id) = 'classic'
  and min(template_name) = 'Classic template'
then 1 else 0 end
from public.organization_document_templates
where organization_id = :'template_test_org' and category = 'administrative';

reset role;
delete from public.organization_document_templates
where organization_id = :'template_test_org' and category = 'administrative';
delete from public.organization_document_template_versions
where organization_id = :'template_test_org' and category = 'administrative';

\echo "Document template versioning, restore, RLS and immutability assertions passed."
