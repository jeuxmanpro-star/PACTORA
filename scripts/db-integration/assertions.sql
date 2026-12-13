\set ON_ERROR_STOP on

-- Seed three independent Auth identities. The profile trigger is installed by migration 001.
insert into auth.users (id, email, raw_user_meta_data) values
  ('10000000-0000-4000-8000-000000000001', 'owner@example.test', '{"full_name":"Owner"}'),
  ('20000000-0000-4000-8000-000000000002', 'viewer@example.test', '{"full_name":"Viewer"}'),
  ('30000000-0000-4000-8000-000000000003', 'outsider@example.test', '{"full_name":"Outsider"}');

-- Owner creates an organization and invites the second identity as viewer.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_organization('PACTORA Test Org', 'pactora-test-org') as org_a \gset
select invitation_id as invite_id
from public.create_org_invitation(
  :'org_a', 'viewer@example.test', 'viewer',
  encode(public.digest('integration-test-invite', 'sha256'), 'hex')
) \gset

-- Invitee accepts using the exact invited email; the role is viewer.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.accept_org_invitation(encode(public.digest('integration-test-invite', 'sha256'), 'hex'));
select public.create_organization('Second Test Org', 'second-test-org') as org_b \gset

-- A viewer cannot change organization settings or create documents.
do $$
begin
  begin
    perform public.update_organization_settings(
      (select id from public.organizations where slug = 'pactora-test-org'),
      '{"name":"Unauthorized rename","country_code":"BF","currency_code":"XOF","timezone":"Africa/Ouagadougou","locale":"fr-FR"}'::jsonb
    );
    raise exception 'Viewer unexpectedly changed organization settings';
  exception when insufficient_privilege then
    null;
  end;

  begin
    insert into public.documents (organization_id, title, created_by)
    values ((select id from public.organizations where slug = 'pactora-test-org'), 'Viewer must not create', auth.uid());
    raise exception 'Viewer unexpectedly created a document';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

-- The outsider cannot read the first or second organization through RLS.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end from public.organizations where id in (:'org_a', :'org_b');

-- Owner changes the organization profile. Audit must record field names, not values.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_organization_settings(
  :'org_a',
  '{"name":"PACTORA Test Org Updated","legal_name":"PACTORA Test Org SARL","contact_email":"contact@example.test","contact_phone":"+22670000000","address_line1":"Avenue Test","address_line2":"","city":"Ouagadougou","region":"Centre","postal_code":"","country_code":"BF","currency_code":"XOF","timezone":"Africa/Ouagadougou","locale":"fr-FR"}'::jsonb
);
select 1 / case when count(*) = 1
  and bool_and(metadata ? 'changed_fields')
  and not bool_or(metadata::text like '%PACTORA Test Org Updated%')
  then 1 else 0 end
from public.audit_logs
where organization_id = :'org_a' and action = 'organization.settings_updated';

-- Repeating identical settings is a no-op: no duplicate audit event.
select public.update_organization_settings(
  :'org_a',
  '{"name":"PACTORA Test Org Updated","legal_name":"PACTORA Test Org SARL","contact_email":"contact@example.test","contact_phone":"+22670000000","address_line1":"Avenue Test","address_line2":"","city":"Ouagadougou","region":"Centre","postal_code":"","country_code":"BF","currency_code":"XOF","timezone":"Africa/Ouagadougou","locale":"fr-FR"}'::jsonb
);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where organization_id = :'org_a' and action = 'organization.settings_updated';

-- Owner promotes the invited user to member. Member can create a document.
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select gen_random_uuid() as document_id \gset
select gen_random_uuid() as version_id \gset
insert into public.documents (id, organization_id, title, created_by)
values (:'document_id', :'org_a', 'Member-created document', auth.uid());

-- Uploaded objects remain unreadable until a matching immutable version is registered.
insert into storage.objects (bucket_id, name)
values ('pactora-private-documents', :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf');
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-private-documents'
  and name = :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf';

insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, created_by
) values (
  :'version_id', :'document_id', :'org_a', 1,
  :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf',
  'document.pdf', 'application/pdf', 1024, auth.uid()
);

select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-private-documents'
  and name = :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf';

-- The client cannot write to the append-only audit log directly.
do $$
begin
  begin
    insert into public.audit_logs (organization_id, action, entity_type)
    values ((select id from public.organizations where slug = 'pactora-test-org'), 'forged.event', 'test');
    raise exception 'Authenticated user unexpectedly wrote an audit event';
  exception when insufficient_privilege then
    null;
  end;
end;
$$;

\echo 'Database integration assertions passed.'
