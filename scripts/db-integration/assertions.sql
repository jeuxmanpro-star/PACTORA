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
  encode(extensions.digest('integration-test-invite', 'sha256'), 'hex')
) \gset

-- Invitee accepts using the exact invited email; the role is viewer.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.accept_org_invitation(encode(extensions.digest('integration-test-invite', 'sha256'), 'hex'));
select public.create_organization('Second Test Org', 'second-test-org') as org_b \gset

-- A viewer cannot change organization settings or create documents.
do $test$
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

  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null,
      'VIEWER-SALES-DENIED',
      'quote',
      'XOF',
      current_date,
      null,
      null,
      '[{"description":"Viewer line","quantity":1,"unit_price_minor":100,"tax_rate":0}]'::jsonb
    );
    raise exception 'Viewer unexpectedly created a sales document';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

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

-- Metadata editing follows RLS: creator and managers may edit, not viewers,
-- other members or outsiders. Roll the fixtures and audit entries back afterward.
begin;
with changed as (
  update public.documents set title = 'Creator edit', description = 'Private note'
  where id = :'document_id' and organization_id = :'org_a' and status = 'active'
  returning id
) select 1 / case when count(*) = 1 then 1 else 0 end from changed;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', true);
with changed as (
  update public.documents set title = 'Owner edit' where id = :'document_id' returning id
) select 1 / case when count(*) = 1 then 1 else 0 end from changed;
select gen_random_uuid() as owner_document_id \gset
insert into public.documents (id, organization_id, title, created_by)
values (:'owner_document_id', :'org_a', 'Owner document', auth.uid());
select 1 / case when count(*) = 2 then 1 else 0 end from public.audit_logs
where entity_id = :'document_id' and action = 'document.updated';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', true);
with changed as (
  update public.documents set title = 'Forbidden' where id = :'owner_document_id' returning id
) select 1 / case when count(*) = 0 then 1 else 0 end from changed;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', true);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', true);
with changed as (
  update public.documents set title = 'Forbidden' where id = :'document_id' returning id
) select 1 / case when count(*) = 0 then 1 else 0 end from changed;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', true);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', true);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'viewer', 'active');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', true);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', true);
with changed as (
  update public.documents set title = 'Forbidden' where id = :'document_id' returning id
) select 1 / case when count(*) = 0 then 1 else 0 end from changed;
rollback;
-- The session identity and member role revert to the pre-test member.


-- Uploaded objects remain unreadable until a matching immutable version is registered.
insert into storage.objects (bucket_id, name)
values ('pactora-private-documents', :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf');
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-private-documents'
  and name = :'org_a' || '/' || :'document_id' || '/' || :'version_id' || '/document.pdf';

-- New versions cannot be registered without a well-formed SHA-256 digest.
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.document_id', :'document_id', false);
select set_config('pactora.test.version_id', :'version_id', false);
do $test$
begin
  begin
    insert into public.document_versions (
      id, document_id, organization_id, version_number, storage_path,
      original_filename, mime_type, byte_size, created_by
    ) values (
      current_setting('pactora.test.version_id')::uuid,
      current_setting('pactora.test.document_id')::uuid,
      current_setting('pactora.test.org_a')::uuid, 1,
      current_setting('pactora.test.org_a') || '/' || current_setting('pactora.test.document_id') || '/' || current_setting('pactora.test.version_id') || '/document.pdf',
      'document.pdf', 'application/pdf', 1024, auth.uid()
    );
    raise exception 'A document version without a checksum was accepted';
  exception when check_violation then null;
  end;
  begin
    insert into public.document_versions (
      id, document_id, organization_id, version_number, storage_path,
      original_filename, mime_type, byte_size, checksum_sha256, created_by
    ) values (
      current_setting('pactora.test.version_id')::uuid,
      current_setting('pactora.test.document_id')::uuid,
      current_setting('pactora.test.org_a')::uuid, 1,
      current_setting('pactora.test.org_a') || '/' || current_setting('pactora.test.document_id') || '/' || current_setting('pactora.test.version_id') || '/document.pdf',
      'document.pdf', 'application/pdf', 1024, 'not-a-sha256-digest', auth.uid()
    );
    raise exception 'A document version with a malformed checksum was accepted';
  exception when check_violation then null;
  end;
end;
$test$;

insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  current_setting('pactora.test.version_id')::uuid,
  current_setting('pactora.test.document_id')::uuid,
  current_setting('pactora.test.org_a')::uuid, 1,
  current_setting('pactora.test.org_a') || '/' || current_setting('pactora.test.document_id') || '/' || current_setting('pactora.test.version_id') || '/document.pdf',
  'document.pdf', 'application/pdf', 1024, repeat('a', 64), auth.uid()
);

-- RELAY: the original signer can delegate once; the original token is invalidated.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_signature_envelope(
  :'org_a', :'document_id', :'version_id',
  'RELAY integration test', null, now() + interval '1 day', 'parallel',
  jsonb_build_array(jsonb_build_object(
    'email','owner@example.test',
    'name','Original Signer',
    'order',1,
    'token_hash',encode(extensions.digest(convert_to('relaytesttokenrelaytesttokenrelaytesttokenx','UTF8'),'sha256'),'hex')
  ))
) as relay_test_envelope_id \gset
select public.send_signature_envelope(:'org_a', :'relay_test_envelope_id');
select public.delegate_public_signature(
  'relaytesttokenrelaytesttokenrelaytesttokenx',
  'Authorized Delegate',
  'delegate@example.test',
  'Original signer is unavailable for this signing window.',
  'I explicitly authorize delegation of this signature request to the named delegate.',
  encode(extensions.digest(convert_to(repeat('n',43),'UTF8'),'sha256'),'hex')
) as relay_test_delegation_id \gset

select 1 / case when exists (
  select 1 from public.signature_delegations
  where id=:'relay_test_delegation_id'
    and organization_id=:'org_a'
    and envelope_id=:'relay_test_envelope_id'
    and delegator_name='Original Signer'
    and delegate_name='Authorized Delegate'
    and delegate_email='delegate@example.test'
) and exists (
  select 1 from public.signature_participants
  where envelope_id=:'relay_test_envelope_id'
    and display_name='Authorized Delegate'
    and email='delegate@example.test'
    and token_hash=encode(extensions.digest(convert_to(repeat('n',43),'UTF8'),'sha256'),'hex')
    and status='pending'
) then 1 else 0 end;

-- Only the replacement token can retrieve the signing request after delegation.
select 1 / case when
  (select count(*)=0 from public.get_public_signature_request('relaytesttokenrelaytesttokenrelaytesttokenx'))
  and
  (select count(*)=1 from public.get_public_signature_request(repeat('n',43))
    where signer_name='Authorized Delegate' and signer_email='delegate@example.test')
then 1 else 0 end;

-- Delegation is one-hop only; a delegate cannot pass the same signature onward.
do $test$
begin
  begin
    perform public.delegate_public_signature(
      repeat('n',43),'Second Delegate','second@example.test',
      'Second delegation attempt is intentionally blocked.',
      'I explicitly authorize this second delegation attempt.',
      encode(extensions.digest(convert_to(repeat('z',43),'UTF8'),'sha256'),'hex')
    );
    raise exception 'A delegated signature was delegated a second time';
  exception when check_violation then null;
  end;
end;
$test$;

-- LOCUS stores one optional, consented browser-location snapshot per signer.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_signature_envelope(
  :'org_a', :'document_id', :'version_id',
  'LOCUS integration test', null, now() + interval '1 day', 'parallel',
  jsonb_build_array(jsonb_build_object(
    'email','owner@example.test',
    'name','LOCUS Test Signer',
    'order',1,
    'token_hash',encode(extensions.digest(convert_to('locustesttokenlocustesttokenlocustesttokenx','UTF8'),'sha256'),'hex')
  ))
) as locus_test_envelope_id \gset
select public.send_signature_envelope(:'org_a', :'locus_test_envelope_id');
select public.record_public_signature_location(
  'locustesttokenlocustesttokenlocustesttokenx',
  'Je consens explicitement à partager la position de mon terminal pour cette signature.',
  12.345678, -1.234567, 25, now()
) as locus_test_evidence_id \gset
select 1 / case when exists (
  select 1 from public.signature_location_evidence
  where id=:'locus_test_evidence_id'
    and organization_id=:'org_a'
    and envelope_id=:'locus_test_envelope_id'
    and latitude=12.345678 and longitude=-1.234567
    and accuracy_meters=25
    and consent_version='locus-v1'
) then 1 else 0 end;

-- A retry returns the original immutable capture and never overwrites its coordinates.
select public.record_public_signature_location(
  'locustesttokenlocustesttokenlocustesttokenx',
  'Je consens explicitement à partager la position de mon terminal pour cette signature.',
  45.000000, 3.000000, 40, now()
) as locus_retry_evidence_id \gset
select 1 / case when
  :'locus_retry_evidence_id'::uuid=:'locus_test_evidence_id'::uuid
  and (select count(*)=1 from public.signature_location_evidence
    where participant_id=(select id from public.signature_participants
      where envelope_id=:'locus_test_envelope_id'))
  and (select latitude=12.345678 and longitude=-1.234567
    from public.signature_location_evidence where id=:'locus_test_evidence_id')
then 1 else 0 end;

-- Invalid coordinates and missing consent are rejected before evidence is stored.
select set_config('pactora.test.locus_envelope_id', :'locus_test_envelope_id', false);
do $test$
begin
  begin
    perform public.record_public_signature_location(
      'locustesttokenlocustesttokenlocustesttokenx',
      'Je consens explicitement à partager la position de mon terminal pour cette signature.',
      91, 0, 20, now()
    );
    raise exception 'LOCUS accepted an out-of-range latitude';
  exception when sqlstate '22023' then null;
  end;
  begin
    perform public.record_public_signature_location(
      'locustesttokenlocustesttokenlocustesttokenx',
      '',
      12, 0, 20, now()
    );
    raise exception 'LOCUS accepted missing consent';
  exception when sqlstate '22023' then null;
  end;
end;
$test$;


-- LOCUS + signature are one atomic operation: a rejected signature rolls back location evidence.
select public.create_signature_envelope(
  :'org_a', :'document_id', :'version_id',
  'LOCUS atomicity integration test', null, now() + interval '1 day', 'parallel',
  jsonb_build_array(jsonb_build_object(
    'email','owner@example.test',
    'name','LOCUS Atomic Signer',
    'order',1,
    'token_hash',encode(extensions.digest(convert_to('locusatomictokenlocusatomictokenlocusatomictoken','UTF8'),'sha256'),'hex')
  ))
) as locus_atomic_envelope_id \gset
select public.send_signature_envelope(:'org_a', :'locus_atomic_envelope_id');

-- The public signing gate requires the frozen PDF preview to be recorded first.
reset role;
set role service_role;
select count(*) from public.get_public_signature_preview(
  'locusatomictokenlocusatomictokenlocusatomictoken'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

-- The public browser role cannot bypass the server-side signature evidence pipeline.
do $test$
begin
  begin
    perform public.record_public_signature_with_optional_location(
      'locusatomictokenlocusatomictokenlocusatomictoken',
      'LOCUS Atomic Signer',
      '',
      'Je consens explicitement à partager la position de mon terminal pour cette signature.',
      12.345678,-1.234567,25,now()
    );
    raise exception 'Authenticated user unexpectedly invoked the server-only signing RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Exercise the atomic business rules with the trusted server role, as the server action does.
reset role;
set role service_role;
do $test$
begin
  begin
    perform public.record_public_signature_with_optional_location(
      'locusatomictokenlocusatomictokenlocusatomictoken',
      'LOCUS Atomic Signer',
      '',
      'Je consens explicitement à partager la position de mon terminal pour cette signature.',
      12.345678,-1.234567,25,now()
    );
    raise exception 'An invalid signature unexpectedly succeeded';
  exception when sqlstate '22023' then null;
  end;
end;
$test$;
-- Inspect the private evidence ledger as the database owner; service_role deliberately
-- has only the privileges needed by the server RPC, not direct ledger read access.
reset role;
select 1 / case when not exists (
  select 1 from public.signature_location_evidence e
  join public.signature_participants p on p.id=e.participant_id
  where p.envelope_id=:'locus_atomic_envelope_id'
) and exists (
  select 1 from public.signature_participants
  where envelope_id=:'locus_atomic_envelope_id' and status in ('pending','viewed')
) then 1 else 0 end;

-- Exercise the successful mutation through the same trusted role as the server action.
set role service_role;
-- A valid signature stores both records together.
select public.record_public_signature_with_optional_location(
  'locusatomictokenlocusatomictokenlocusatomictoken',
  'LOCUS Atomic Signer',
  'Je confirme avoir lu le document et accepte la signature électronique.',
  'Je consens explicitement à partager la position de mon terminal pour cette signature.',
  12.345678,-1.234567,25,now()
) as locus_atomic_signed_envelope_id \gset

-- Verify the evidence as the database test owner: service_role may execute the
-- mutation RPC but intentionally has no direct SELECT grant on evidence tables.
reset role;
select 1 / case when :'locus_atomic_signed_envelope_id'::uuid=:'locus_atomic_envelope_id'::uuid
  and exists(select 1 from public.signature_location_evidence e
    join public.signature_participants p on p.id=e.participant_id
    where p.envelope_id=:'locus_atomic_envelope_id' and p.status='signed')
  and exists(select 1 from public.signature_events
    where envelope_id=:'locus_atomic_envelope_id' and event_type='signed')
then 1 else 0 end;

-- Run as the migration-test database owner so trigger behavior is tested independently of API grants.
reset role;
do $test$
begin
  begin
    update public.document_versions
    set checksum_sha256 = repeat('b', 64)
    where id = current_setting('pactora.test.version_id')::uuid;
    raise exception 'A document version checksum was mutable';
  exception when check_violation then null;
  end;
  begin
    delete from public.document_versions
    where id = current_setting('pactora.test.version_id')::uuid;
    raise exception 'A document version was deletable';
  exception when check_violation then null;
  end;
end;
$test$;
set role authenticated;

select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-private-documents'
  and name = :'org_a' || '/' || current_setting('pactora.test.document_id')::uuid || '/' || current_setting('pactora.test.version_id')::uuid || '/document.pdf';

-- The client cannot write to the append-only audit log directly.
do $test$
begin
  begin
    insert into public.audit_logs (organization_id, action, entity_type)
    values ((select id from public.organizations where slug = 'pactora-test-org'), 'forged.event', 'test');
    raise exception 'Authenticated user unexpectedly wrote an audit event';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;


-- Commercial ledger: database-derived totals, permissions, automatic numbering and payment invariants.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'member',
  'active'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);

insert into public.business_contacts (organization_id, kind, display_name, created_by)
values ((select id from public.organizations where slug = 'pactora-test-org'),
        'customer', 'Commercial Test Customer', auth.uid())
returning id as commercial_contact_id \gset

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'quote', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Service A","quantity":2.5,"unit_price_minor":10000,"tax_rate":20,"line_subtotal_minor":999999,"line_total_minor":999999}]'::jsonb
) as quote_id \gset

select 1 / case when count(*) = 1
  and min(subtotal_minor) = 25000
  and min(tax_minor) = 5000
  and min(total_minor) = 30000
  and min(status) = 'draft'
  and min(document_number) ~ '^DEV-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'quote_id';

-- Invalid lines roll back the header, number allocation and audit event.
do $test$
begin
  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'AUTO', 'quote', 'XOF', current_date, null, null,
      '[{"description":"Invalid quantity","quantity":0,"unit_price_minor":100,"tax_rate":0}]'::jsonb
    );
    raise exception 'Invalid document line unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.sales_documents where document_number like 'DEV-' || extract(year from current_date)::int || '-%';
do $test$
begin
  begin
    perform count(*) from public.sales_document_sequences;
    raise exception 'Authenticated user unexpectedly read private numbering counters';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

reset role;
select 1 / case when count(*) = 1 and min(last_issued) = 1 then 1 else 0 end
from public.sales_document_sequences
where document_type = 'quote' and document_year = extract(year from current_date)::int;
set role authenticated;

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Service B","quantity":2.5,"unit_price_minor":10000,"tax_rate":20}]'::jsonb
) as invoice_id \gset

select 1 / case when count(*) = 1
  and min(document_number) ~ '^FAC-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Promote the member to manager: issuing and collecting payments are manager operations.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);

update public.sales_documents set status = 'sent' where id = :'invoice_id';
update public.sales_documents set status = 'sent' where id = :'quote_id';
update public.sales_documents set status = 'accepted' where id = :'quote_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 10000, 'XOF', 'mobile_money', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'partially_paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Reject a payment one minor unit above the outstanding balance.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'invoice' and issue_date = current_date),
      20001, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Overpayment unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.sales_payments where sales_document_id = :'invoice_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', 20000, 'XOF', 'cash', auth.uid()
);
select 1 / case when count(*) = 1 and min(status) = 'paid' then 1 else 0 end
from public.sales_documents where id = :'invoice_id';

-- Paid invoices cannot move backwards to sent.
do $test$
begin
  begin
    update public.sales_documents set status = 'sent'
    where document_type = 'invoice' and issue_date = current_date;
    raise exception 'Paid invoice unexpectedly moved backwards';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- A quote cannot receive a payment even when the actor is a manager.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'quote' and status = 'accepted' and issue_date = current_date),
      1, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Quote payment unexpectedly succeeded';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- Convert an accepted quote once into a draft invoice, preserving its line values.
select public.convert_accepted_quote_to_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'quote_id',
  current_date,
  current_date + 30
) as converted_invoice_id \gset

select 1 / case when count(*) = 1
  and min(document_type) = 'invoice'
  and min(status) = 'draft'
  and min(source_document_id::text) = :'quote_id'
  and min(total_minor) = 30000
  and min(document_number) ~ '^FAC-[0-9]{4}-[0-9]{5}$'
  then 1 else 0 end
from public.sales_documents where id = :'converted_invoice_id';

select 1 / case when count(*) = 1
  and min(description) = 'Service A'
  and min(line_total_minor) = 30000
  then 1 else 0 end
from public.sales_document_lines where sales_document_id = :'converted_invoice_id';

-- A rejected quote remains historical and cannot be converted.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'quote', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Declined service","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as rejected_quote_id \gset
update public.sales_documents set status = 'sent' where id = :'rejected_quote_id';
update public.sales_documents set status = 'rejected' where id = :'rejected_quote_id';

do $test$
begin
  begin
    perform public.convert_accepted_quote_to_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'quote' and status = 'rejected' and issue_date = current_date),
      current_date,
      null
    );
    raise exception 'Rejected quote was unexpectedly converted';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- The source quote cannot be converted twice.
do $test$
begin
  begin
    perform public.convert_accepted_quote_to_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_type = 'quote' and status = 'accepted' and issue_date = current_date),
      current_date,
      null
    );
    raise exception 'Quote was converted more than once';
  exception when unique_violation then
    null;
  end;
end;
$test$;

-- A converted quote cannot be rejected or voided.
do $test$
begin
  begin
    update public.sales_documents set status = 'void'
    where document_type = 'quote' and status = 'accepted' and issue_date = current_date;
    raise exception 'Converted quote status unexpectedly changed';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- The source quote's commercial terms are frozen after conversion.
do $test$
begin
  begin
    update public.sales_documents set notes = 'Tampered after conversion'
    where document_type = 'quote' and status = 'accepted' and issue_date = current_date;
    raise exception 'Converted quote terms unexpectedly changed';
  exception when check_violation then
    null;
  end;
end;
$test$;

-- Clients cannot alter database-calculated aggregate totals directly.
do $test$
begin
  begin
    update public.sales_documents set total_minor = 1
    where document_type = 'invoice' and issue_date = current_date;
    raise exception 'Direct aggregate total update unexpectedly succeeded';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

-- Audit events are visible only to organization administrators.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select 1 / case when count(*) = 4 then 1 else 0 end
from public.audit_logs
where action = 'sales_document.created'
  and entity_id in (:'quote_id', :'invoice_id', :'converted_invoice_id', :'rejected_quote_id')
  and metadata ->> 'document_number' ~ '^(DEV|FAC)-[0-9]{4}-[0-9]{5}$';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'sales_document.converted_from_quote'
  and entity_id = :'converted_invoice_id'
  and metadata ->> 'source_quote_id' = :'quote_id';


-- Credit notes reserve invoice value and are not negative cash payments.
select public.create_credit_note_from_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', current_date, 'Partial service credit',
  '[{"description":"Service adjustment","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as credit_note_id \gset

select 1 / case when count(*) = 1
  and min(document_type) = 'credit_note'
  and min(status) = 'draft'
  and min(credited_invoice_id::text) = :'invoice_id'
  and min(document_number) ~ '^AVO-[0-9]{4}-[0-9]{5}$'
  and min(total_minor) = 5000
  then 1 else 0 end
from public.sales_documents where id = :'credit_note_id';

-- The generic RPC cannot create an unlinked credit note.
do $test$
begin
  begin
    perform public.create_sales_document_with_lines(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'AUTO', 'credit_note', 'XOF', current_date, null, null,
      '[{"description":"Unlinked credit","quantity":1,"unit_price_minor":1,"tax_rate":0}]'::jsonb
    );
    raise exception 'Unlinked credit note unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

-- Credit-note reservations cannot exceed the source invoice total.
do $test$
begin
  begin
    perform public.create_credit_note_from_invoice(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), current_date, 'Excess credit',
      '[{"description":"Excess adjustment","quantity":1,"unit_price_minor":25001,"tax_rate":0}]'::jsonb
    );
    raise exception 'Over-credit unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

update public.sales_documents set status = 'sent' where id = :'credit_note_id';

insert into public.sales_refunds (
  organization_id, sales_document_id, credit_note_id,
  amount_minor, currency, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'invoice_id', :'credit_note_id', 4000, 'XOF', 'mobile_money', auth.uid()
);

select 1 / case when count(*) = 1 and sum(amount_minor) = 4000 then 1 else 0 end
from public.sales_refunds where sales_document_id = :'invoice_id';

-- Refunds allocated to a credit note cannot exceed that note's issued amount.
do $test$
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, credit_note_id,
      amount_minor, currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), (select id from public.sales_documents where document_number = 'AVO-' || extract(year from current_date)::int || '-00001'), 1001, 'XOF', 'cash', auth.uid()
    );
    raise exception 'Refund exceeded linked credit note amount';
  exception when check_violation then null;
  end;
end;
$test$;

-- Unallocated refunds still cannot exceed cash actually received.
do $test$
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, amount_minor,
      currency, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'), 26001, 'XOF', 'bank_transfer', auth.uid()
    );
    raise exception 'Refund exceeded received cash';
  exception when check_violation then null;
  end;
end;
$test$;

-- Refund ledger rows are append-only.
do $test$
begin
  begin
    update public.sales_refunds set notes = 'tampered'
    where sales_document_id = (select id from public.sales_documents where document_number = 'FAC-' || extract(year from current_date)::int || '-00001');
    raise exception 'Refund update unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A credit note with a recorded cash refund cannot be voided retroactively.
do $test$
begin
  begin
    update public.sales_documents set status = 'void'
    where document_type = 'credit_note'
      and credited_invoice_id = (
        select id from public.sales_documents
        where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'
      );
    raise exception 'Refunded credit note unexpectedly voided';
  exception when check_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 1 and min(status) = 'sent' then 1 else 0 end
from public.sales_documents
where document_type = 'credit_note'
  and credited_invoice_id = (
    select id from public.sales_documents
    where document_number = 'FAC-' || extract(year from current_date)::int || '-00001'
  );


-- Issued credit notes reduce the amount that can still be collected on an invoice.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null, 'AUTO', 'invoice', 'XOF', current_date, null, 'Net receivable test',
  '[{"description":"Net balance invoice","quantity":1,"unit_price_minor":25000,"tax_rate":0}]'::jsonb
) as net_invoice_id \gset

update public.sales_documents set status = 'sent'
where id = :'net_invoice_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 10000, 'XOF', current_date, 'cash', auth.uid()
);

select public.create_credit_note_from_invoice(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', current_date, 'Issued credit changes receivable',
  '[{"description":"Credit adjustment","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as net_credit_note_id \gset

update public.sales_documents set status = 'sent'
where id = :'net_credit_note_id';

-- The remaining net receivable is 10,000 XOF; a 10,001 XOF payment must fail.
do $test$
begin
  begin
    insert into public.sales_payments (
      organization_id, sales_document_id, amount_minor, currency,
      payment_date, method, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where notes = 'Net receivable test' and document_type = 'invoice'),
      10001, 'XOF', current_date, 'cash', auth.uid()
    );
    raise exception 'Payment exceeded the net receivable after an issued credit note';
  exception when check_violation then null;
  end;
end;
$test$;


-- Reconciliation follows the net receivable, not the gross invoice total.
-- After 10,000 XOF cash and a 5,000 XOF issued credit on a 25,000 XOF
-- invoice, the remaining 10,000 XOF payment settles the invoice.
select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 10000, 'XOF', current_date, 'cash', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

-- A 1,000 XOF refund reopens the settled invoice to partially_paid.
insert into public.sales_refunds (
  organization_id, sales_document_id, credit_note_id,
  amount_minor, currency, refund_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', :'net_credit_note_id',
  1000, 'XOF', current_date, 'mobile_money', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';

-- A further 1,000 XOF payment settles the reopened invoice again.
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency,
  payment_date, method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'net_invoice_id', 1000, 'XOF', current_date, 'cash', auth.uid()
);

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.sales_documents where id = :'net_invoice_id';


-- Expense management: supplier validation, approval separation and outgoing cash ledger.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

insert into public.business_contacts (organization_id, kind, display_name, created_by)
values ((select id from public.organizations where slug = 'pactora-test-org'),
        'supplier', 'PACTORA Test Supplier', auth.uid())
returning id as expense_supplier_id \gset

select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Office supplies purchase',
  current_date,
  current_date + 14,
  'XOF',
  'Outgoing payment integration test',
  '[{"description":"Paper and stationery","quantity":2,"unit_price_minor":5000,"tax_rate":0},{"description":"Printer ink","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as expense_id \gset

select 1 / case when count(*) = 1
  and min(expense_number) like 'DEP-%'
  and char_length(min(expense_number)) = 14
  and min(status) = 'draft'
  and min(subtotal_minor) = 15000
  and min(tax_minor) = 0
  and min(total_minor) = 15000
  then 1 else 0 end
from public.expenses where id = :'expense_id';

-- A member may prepare an expense but cannot approve it or move money.
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'member',
  'active'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);

do $test$
begin
  begin
    perform public.approve_expense(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase')
    );
    raise exception 'A member unexpectedly approved an expense';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.record_expense_payment(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase'),
      1, current_date, 'cash', null, null
    );
    raise exception 'A member unexpectedly recorded an outgoing payment';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);

select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id'
);

select 1 / case when count(*) = 1 and min(status) = 'approved'
  and min(approved_by::text) = '20000000-0000-4000-8000-000000000002'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

-- Direct table writes must be denied; privileged status transitions are covered by RPC tests.
reset role;
do $test$
begin
  begin
    update public.expenses set status = 'partially_paid'
    where description = 'Office supplies purchase';
    raise exception 'Unpaid expense was marked partially_paid without a ledger entry';
  exception when check_violation or insufficient_privilege then null;
  end;
  begin
    update public.expenses set status = 'paid'
    where description = 'Office supplies purchase';
    raise exception 'Unpaid expense was marked paid without a ledger entry';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;
set role authenticated;

-- Approved financial terms cannot be changed through the authenticated SQL session.
reset role;
do $test$
begin
  begin
    update public.expenses set total_minor = 1
    where id = (select id from public.expenses where description = 'Office supplies purchase');
    raise exception 'Approved expense total unexpectedly changed';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;

-- The authenticated manager cannot record an outgoing overpayment.
set role authenticated;
do $test$
begin
  begin
    perform public.record_expense_payment(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'Office supplies purchase'),
      15001, current_date, 'cash', null, null
    );
    raise exception 'Outgoing overpayment unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id', 5000, current_date, 'mobile_money', 'EXP-PAY-001', 'First instalment'
) as expense_payment_one \gset

select 1 / case when count(*) = 1 and min(status) = 'partially_paid'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_id', 10000, current_date, 'bank_transfer', 'EXP-PAY-002', 'Final instalment'
) as expense_payment_two \gset

select 1 / case when count(*) = 1 and min(status) = 'paid'
  then 1 else 0 end
from public.expenses where id = :'expense_id';

select 1 / case when count(*) = 2 and sum(amount_minor) = 15000
  then 1 else 0 end
from public.expense_payments where expense_id = :'expense_id';

-- Audit-log visibility is intentionally restricted to organization admins.
-- Switch from the finance manager to the organization owner before asserting events.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);

select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'expense.created'
  and entity_type = 'expense'
  and entity_id = :'expense_id';

select 1 / case when count(*) = 2 then 1 else 0 end
from public.audit_logs
where action = 'expense.payment_recorded' and entity_id in (:'expense_payment_one', :'expense_payment_two');

-- The outgoing-payment ledger is immutable even if a privileged SQL path is used.
reset role;
do $test$
begin
  begin
    update public.expense_payments set notes = 'tampered'
    where id = (select id from public.expense_payments where expense_id = (select id from public.expenses where description = 'Office supplies purchase') limit 1);
    raise exception 'Outgoing payment update unexpectedly succeeded';
  exception when check_violation or insufficient_privilege then null;
  end;
  begin
    delete from public.expense_payments
    where id = (select id from public.expense_payments where expense_id = (select id from public.expenses where description = 'Office supplies purchase') limit 1);
    raise exception 'Outgoing payment deletion unexpectedly succeeded';
  exception when check_violation or insufficient_privilege then null;
  end;
end;
$test$;

-- Voiding an approved but unpaid expense clears approval metadata atomically.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Approved expense voiding test',
  current_date,
  null,
  'XOF',
  null,
  '[{"description":"Unused order","quantity":1,"unit_price_minor":2500,"tax_rate":0}]'::jsonb
) as void_expense_id \gset
-- The creator is the owner; a separate manager performs the approval.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);
select 1 / case when auth.uid() = '20000000-0000-4000-8000-000000000002'::uuid
  and public.can_manage_org(:'org_a'::uuid)
  and (select created_by = '10000000-0000-4000-8000-000000000001'::uuid
       from public.expenses where id = :'void_expense_id')
  then 1 else 0 end;
select public.approve_expense(:'org_a', :'void_expense_id');
reset role;
update public.expenses set status = 'void' where id = :'void_expense_id';
select 1 / case when count(*) = 1
  and min(status) = 'void'
  and bool_and(approved_by is null)
  and bool_and(approved_at is null)
  then 1 else 0 end
from public.expenses where id = :'void_expense_id';

-- An unrelated organization cannot see the expense through RLS.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.expenses where id = :'expense_id';

\echo 'Database integration assertions passed.'


-- Expense budget lifecycle: editable draft, manager activation, immutable allocations,
-- and separate committed-obligation versus cash-paid reporting.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- A second approved expense is only partially paid. Budget reporting must not
-- confuse the full committed amount with the smaller cash payment.
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Partially paid supplies',
  current_date,
  current_date + 7,
  'XOF',
  null,
  '[{"description":"Packaging materials","quantity":1,"unit_price_minor":10000,"tax_rate":0}]'::jsonb
) as budget_partial_expense_id \gset
-- The owner created this expense; promote the separate approver for this
-- isolated test, then restore the regular-member fixture immediately afterward.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'budget_partial_expense_id'
);
select public.record_expense_payment(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'budget_partial_expense_id', 4000, current_date, 'cash', null, null
);

select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null,
  'Operating budget test',
  current_date,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":30000}]'::jsonb
) as expense_budget_id \gset

select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_budget_id',
  'Operating budget revised',
  current_date,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":30000}]'::jsonb
);

select 1 / case when count(*) = 1
  and min(name) = 'Operating budget revised'
  and min(status) = 'draft'
  then 1 else 0 end
from public.expense_budgets where id = :'expense_budget_id';

select public.activate_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_budget_id'
);

select 1 / case when count(*) = 1
  and min(budget_status) = 'active'
  and min(budgeted_minor) = 30000
  and min(committed_minor) = 25000
  and min(paid_cash_minor) = 19000
  and min(remaining_minor) = 5000
  then 1 else 0 end
from public.expense_budget_performance
where budget_id = :'expense_budget_id' and category = 'supplies';

-- Restore the viewer's member role after the manager-only budget workflow.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'member',
  'active'
);

-- A regular member cannot create a budget, even with a valid payload.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $test$
begin
  begin
    perform public.save_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      null, 'Member budget attempt', current_date, current_date + 1,
      'XOF', '[{"category":"supplies","amount_minor":1000}]'::jsonb
    );
    raise exception 'A regular member unexpectedly created a budget';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- An active budget cannot be edited through its RPC.
do $test$
begin
  begin
    perform public.save_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expense_budgets where name = 'Operating budget revised'),
      'Attempted active budget edit',
      current_date,
      current_date,
      'XOF',
      '[{"category":"supplies","amount_minor":1}]'::jsonb
    );
    raise exception 'Active budget unexpectedly accepted an edit';
  exception when no_data_found then null;
  end;
end;
$test$;

-- A second active budget cannot overlap the same organization's currency period.
select public.save_expense_budget(
  (select id from public.organizations where slug = 'pactora-test-org'),
  null,
  'Overlapping budget test',
  current_date - 1,
  current_date,
  'XOF',
  '[{"category":"supplies","amount_minor":1000}]'::jsonb
) as overlapping_budget_id \gset

do $test$
begin
  begin
    perform public.activate_expense_budget(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expense_budgets where name = 'Overlapping budget test')
    );
    raise exception 'Overlapping active budget unexpectedly activated';
  exception when check_violation then null;
  end;
end;
$test$;

-- Even a privileged SQL path cannot mutate allocations after activation.
reset role;
do $test$
begin
  begin
    update public.expense_budget_lines
    set amount_minor = 1
    where budget_id = (select id from public.expense_budgets where name = 'Operating budget revised');
    raise exception 'Active budget allocation unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    update public.expense_budget_lines
    set budget_id = (select id from public.expense_budgets where name = 'Overlapping budget test')
    where budget_id = (select id from public.expense_budgets where name = 'Operating budget revised');
    raise exception 'An active allocation unexpectedly moved to another budget';
  exception when check_violation then null;
  end;
end;
$test$;

-- A different organization member cannot see this budget performance row.
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.expense_budget_performance where budget_id = :'expense_budget_id';


-- Treasury: attributed receipts, refunds, supplier payments and internal transfers
-- must derive account balances without duplicating the underlying financial ledgers.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Main cash desk', 'cash', 'XOF', 5000, current_date
) as cash_account_main_id \gset
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Mobile wallet', 'mobile_money', 'XOF', 1000, current_date
) as cash_account_mobile_id \gset

-- A fresh issued invoice receives a partially refunded, account-attributed receipt.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, null,
  '[{"description":"Treasury receipt test","quantity":1,"unit_price_minor":10000,"tax_rate":0}]'::jsonb
) as treasury_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'treasury_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_invoice_id', 7500, 'XOF', current_date,
  'mobile_money', auth.uid(), :'cash_account_main_id'
);
insert into public.sales_refunds (
  organization_id, sales_document_id, amount_minor, currency, refund_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_invoice_id', 1000, 'XOF', current_date,
  'cash', auth.uid(), :'cash_account_main_id'
);

-- A supplier payment uses the account-aware RPC; the legacy RPC remains available
-- for historical or not-yet-attributed cash movements.
-- The treasury approval test needs a manager; the budget security test above
-- intentionally restored this fixture user to the regular member role.
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);
select 1 / case when exists (
  select 1 from public.organization_memberships
  where organization_id = (select id from public.organizations where slug = 'pactora-test-org')
    and user_id = '20000000-0000-4000-8000-000000000002'
    and role = 'manager' and status = 'active'
) then 1 else 0 end as treasury_manager_fixture_verified;
select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id',
  'supplies',
  'Treasury attributed expense',
  current_date,
  current_date + 7,
  'XOF',
  null,
  '[{"description":"Treasury test supply","quantity":1,"unit_price_minor":2000,"tax_rate":0}]'::jsonb
) as treasury_expense_id \gset
-- The owner created this expense; the separate manager approves it.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_expense_id'
);
select public.record_expense_payment_with_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'treasury_expense_id', 2000, current_date, 'bank_transfer',
  :'cash_account_main_id', 'TREASURY-EXP-001', null
) as treasury_expense_payment_id \gset

-- Restore the regular-member fixture before the following RLS checks.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'member',
  'active'
);

select public.create_cash_transfer(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'cash_account_main_id', :'cash_account_mobile_id',
  1500, 'XOF', current_date, 'TREASURY-TRANSFER-001', null
) as treasury_transfer_id \gset

select 1 / case when count(*) = 1
  and min(balance_minor) = 8000
  and min(movement_total_minor) = 3000
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(balance_minor) = 2500
  and min(movement_total_minor) = 1500
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_mobile_id';

-- The transfer changes the distribution between accounts, never the organization's
-- aggregate cash position. Legacy, unattributed rows are intentionally excluded.
select 1 / case when sum(balance_minor) = 10500
  then 1 else 0 end
from public.cash_account_balances
where organization_id = (select id from public.organizations where slug = 'pactora-test-org')
  and currency = 'XOF';

select 1 / case when count(*) = 4
  and sum(case when direction = 'in' then amount_minor else -amount_minor end) = 3000
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(movement_type) = 'transfer_in'
  and min(direction) = 'in'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_mobile_id';

-- Audit history is visible to organization admins, not finance managers.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);

select 1 / case when count(*) = 2 then 1 else 0 end
from public.audit_logs
where action = 'cash_account.created'
  and entity_id in (:'cash_account_main_id', :'cash_account_mobile_id');
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'cash_transfer.recorded' and entity_id = :'treasury_transfer_id';

-- Reconcile a legacy payment without mutating its immutable source row.
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Historical reconciliation', 'bank', 'XOF', 0, current_date
) as cash_account_historical_id \gset
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'cash_account.created'
  and entity_id = :'cash_account_historical_id';

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Legacy receipt attribution test',
  '[{"description":"Legacy receipt attribution test","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as historical_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'historical_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'historical_invoice_id', 600, 'XOF', current_date,
  'bank_transfer', auth.uid()
);

select public.attribute_historical_cash_movement(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'sales_payment',
  (select id from public.sales_payments where sales_document_id = :'historical_invoice_id'),
  :'cash_account_historical_id'
) as historical_attribution_id \gset

select 1 / case when count(*) = 1 and min(balance_minor) = 600
  and min(movement_total_minor) = 600
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_historical_id';

select 1 / case when count(*) = 1 and min(direction) = 'in'
  and min(amount_minor) = 600
  and min(source_type) = 'sales_payment'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_historical_id';

-- The source payment remains unmodified; the attribution is a separate audit event.
select 1 / case when count(*) = 1 and bool_and(account_id is null)
  then 1 else 0 end
from public.sales_payments
where sales_document_id = :'historical_invoice_id';
select 1 / case when count(*) = 1
  and min(metadata ->> 'source_type') = 'sales_payment'
  and min(metadata ->> 'account_id') = :'cash_account_historical_id'
  then 1 else 0 end
from public.audit_logs
where action = 'cash_movement.attributed'
  and entity_id = :'historical_attribution_id';

do $test$
begin
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Legacy receipt attribution test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A historical movement was attributed twice';
  exception when unique_violation then null;
  end;
end;
$test$;

-- A source movement dated before the account's opening date cannot be assigned.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date - 1, current_date + 14, 'Pre-opening movement test',
  '[{"description":"Pre-opening movement test","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as preopening_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'preopening_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'preopening_invoice_id', 100, 'XOF', current_date - 1,
  'bank_transfer', auth.uid()
);
do $test$
begin
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Pre-opening movement test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A pre-opening movement was unexpectedly attributed';
  exception when check_violation then null;
  end;
end;
$test$;

-- The successfully attributed source disappears from the queue; the rejected
-- pre-opening movement remains visible to managers for a later valid decision.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_unattributed_movements
where source_id = (select p.id from public.sales_payments p
  join public.sales_documents d on d.id = p.sales_document_id
  where d.notes = 'Legacy receipt attribution test');
select 1 / case when count(*) = 1 and min(source_type) = 'sales_payment'
  then 1 else 0 end
from public.cash_unattributed_movements
where source_id = (select p.id from public.sales_payments p
  join public.sales_documents d on d.id = p.sales_document_id
  where d.notes = 'Pre-opening movement test');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'payment.recorded'
  and entity_id = (select id from public.sales_payments where sales_document_id = :'treasury_invoice_id');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'refund.recorded'
  and entity_id = (select id from public.sales_refunds where sales_document_id = :'treasury_invoice_id');

select 1 / case when count(*) = 1
  and min(metadata ->> 'account_id') = :'cash_account_main_id'
  then 1 else 0 end
from public.audit_logs
where action = 'expense.payment_recorded' and entity_id = :'treasury_expense_payment_id';

-- A future-dated receipt must not fund a transfer dated today.
select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Future-dated receipt test',
  '[{"description":"Future receipt must not fund past transfer","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as future_receipt_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'future_receipt_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'future_receipt_invoice_id', 5000, 'XOF', current_date + 1,
  'bank_transfer', auth.uid(), :'cash_account_main_id'
);

-- A future receipt stays in the activity journal but is excluded from today's balance.
select 1 / case when count(*) = 1
  and min(balance_minor) = 8000
  and min(movement_total_minor) = 3000
  then 1 else 0 end
from public.cash_account_balances
where account_id = :'cash_account_main_id';

select 1 / case when count(*) = 1
  and min(movement_date) = current_date + 1
  and min(amount_minor) = 5000
  and min(direction) = 'in'
  and min(movement_type) = 'receipt'
  then 1 else 0 end
from public.cash_account_movements
where account_id = :'cash_account_main_id'
  and movement_id = (select id from public.sales_payments
    where sales_document_id = :'future_receipt_invoice_id');

-- Internal transfers cannot create an overdraft or consume a future-dated receipt.
do $test$
declare error_message text;
begin
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      8001, 'XOF', current_date, 'OVERDRAFT-PROBE', null
    );
    raise exception 'A transfer exceeding the available source balance unexpectedly succeeded';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message <> 'Transfer exceeds the available source balance on the transfer date' then
      raise;
    end if;
  end;
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      100, 'XOF', current_date + 1, 'FUTURE-TRANSFER-PROBE', null
    );
    raise exception 'A future-dated posted transfer unexpectedly succeeded';
  exception when invalid_parameter_value then
    get stacked diagnostics error_message = message_text;
    if error_message <> 'A posted cash transfer cannot have a future value date' then
      raise;
    end if;
  end;
end;
$test$;

-- Outgoing movements cannot spend a future-dated receipt or overdraw an account.
select public.create_cash_account(
  (select id from public.organizations where slug = 'pactora-test-org'),
  'No liquidity test account', 'bank', 'XOF', 0, current_date
) as cash_account_no_liquidity_id \gset

select public.create_sales_document_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Future-only liquidity test',
  '[{"description":"Future-only liquidity","quantity":1,"unit_price_minor":5000,"tax_rate":0}]'::jsonb
) as future_only_invoice_id \gset
update public.sales_documents set status = 'sent' where id = :'future_only_invoice_id';
insert into public.sales_payments (
  organization_id, sales_document_id, amount_minor, currency, payment_date,
  method, recorded_by, account_id
) values (
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'future_only_invoice_id', 5000, 'XOF', current_date + 1,
  'bank_transfer', auth.uid(), :'cash_account_no_liquidity_id'
);

select public.create_expense_with_lines(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'expense_supplier_id', 'supplies', 'No-liquidity expense',
  current_date, current_date + 7, 'XOF', null,
  '[{"description":"Attempted overdraft","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as no_liquidity_expense_id \gset
-- The owner created this expense; the separate manager approves it.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'manager',
  'active'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}', false);
select public.approve_expense(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'no_liquidity_expense_id'
);

do $test$
declare error_message text;
begin
  begin
    perform public.record_expense_payment_with_account(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.expenses where description = 'No-liquidity expense' order by created_at desc limit 1),
      1, current_date, 'bank_transfer',
      (select id from public.cash_accounts where name = 'No liquidity test account'),
      'NO-LIQUIDITY-PAYMENT', null
    );
    raise exception 'An expense payment spent a future-dated receipt';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message not like 'Cash outflow exceeds the available account balance%' then
      raise;
    end if;
  end;
end;
$test$;

select 1 / case when count(*) = 0 then 1 else 0 end
from public.expense_payments where expense_id = :'no_liquidity_expense_id';
select 1 / case when count(*) = 1 and min(status) = 'approved' then 1 else 0 end
from public.expenses where id = :'no_liquidity_expense_id';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select public.update_org_member(
  (select id from public.organizations where slug = 'pactora-test-org'),
  '20000000-0000-4000-8000-000000000002',
  'member',
  'active'
);

-- A refund dated today cannot consume a receipt dated tomorrow.
do $test$
declare error_message text;
begin
  begin
    insert into public.sales_refunds (
      organization_id, sales_document_id, amount_minor, currency, refund_date,
      method, recorded_by, account_id
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.sales_documents where notes = 'Future-only liquidity test'),
      1, 'XOF', current_date, 'bank_transfer', auth.uid(),
      (select id from public.cash_accounts where name = 'No liquidity test account')
    );
    raise exception 'A refund spent a future-dated receipt';
  exception when check_violation then
    get stacked diagnostics error_message = message_text;
    if error_message not like 'Cash outflow exceeds the available account balance%' then
      raise;
    end if;
  end;
end;
$test$;

-- Managers may use the controlled RPCs, but cannot bypass them with direct table writes.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    insert into public.cash_transfers (
      organization_id, source_account_id, destination_account_id,
      amount_minor, currency, transfer_date, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      1, 'XOF', current_date, auth.uid()
    );
    raise exception 'A manager directly inserted a cash transfer outside the controlled RPC';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.cash_movement_attributions (
      organization_id, source_type, source_id, account_id,
      currency, movement_date, recorded_by
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment', gen_random_uuid(),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      'XOF', current_date, auth.uid()
    );
    raise exception 'A manager directly inserted a historical attribution outside the controlled RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Accounts and transfers are manager-only, immutable and cannot be deleted.
reset role;
do $test$
begin
  begin
    update public.cash_transfers set notes = 'tampered'
    where id = (select id from public.cash_transfers where reference = 'TREASURY-TRANSFER-001');
    raise exception 'Cash transfer unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.cash_transfers where reference = 'TREASURY-TRANSFER-001';
    raise exception 'Cash transfer unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_accounts where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.cash_unattributed_movements where organization_id = :'org_a';
do $test$
begin
  begin
    perform public.create_cash_account(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'Member forbidden account', 'cash', 'XOF', 0, current_date
    );
    raise exception 'A regular member unexpectedly created a cash account';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.attribute_historical_cash_movement(
      (select id from public.organizations where slug = 'pactora-test-org'),
      'sales_payment',
      (select p.id from public.sales_payments p join public.sales_documents d on d.id = p.sales_document_id where d.notes = 'Pre-opening movement test'),
      (select id from public.cash_accounts where name = 'Historical reconciliation')
    );
    raise exception 'A regular member unexpectedly attributed a historical movement';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.archive_cash_account(:'org_a', :'cash_account_mobile_id');
do $test$
begin
  begin
    perform public.create_cash_transfer(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.cash_accounts where name = 'Main cash desk'),
      (select id from public.cash_accounts where name = 'Mobile wallet'),
      100, 'XOF', current_date, null, null
    );
    raise exception 'Transfer to an archived account unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;


-- Contracts and obligations: tenant-scoped commitments, status history and evidence.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_contract_with_obligations(
  :'org_a',
  'Managed services agreement',
  'Burkina Digital Services',
  'service',
  'XOF',
  250000,
  current_date,
  current_date + 365,
  '10000000-0000-4000-8000-000000000001',
  'Contract integration test',
  jsonb_build_array(
    jsonb_build_object(
      'title', 'Initial delivery',
      'description', 'Deliver the first approved milestone',
      'obligation_type', 'deliverable',
      'due_date', current_date + 30,
      'amount_minor', '125000'
    ),
    jsonb_build_object(
      'title', 'Service review',
      'obligation_type', 'milestone',
      'due_date', current_date + 90
    )
  )
) as contract_test_id \gset

select public.create_contract_with_obligations(
  :'org_a',
  'Independent support agreement',
  'Sahel Operations',
  'service',
  'XOF',
  null,
  current_date,
  null,
  null,
  null,
  '[{"title":"External obligation","obligation_type":"deliverable"}]'::jsonb
) as contract_second_id \gset

select 1 / case when count(*) = 1
  and min(contract_number) = 'CTR-' || extract(year from current_date)::integer::text || '-00001'
  and min(status) = 'draft'
  then 1 else 0 end
from public.contracts where id = :'contract_test_id';

select 1 / case when count(*) = 1
  and min(contract_number) = 'CTR-' || extract(year from current_date)::integer::text || '-00002'
  then 1 else 0 end
from public.contracts where id = :'contract_second_id';

select 1 / case when count(*) = 2
  and count(*) filter (where responsible_user_id = '10000000-0000-4000-8000-000000000001') = 2
  and count(*) filter (where currency = 'XOF') = 1
  then 1 else 0 end
from public.contract_obligations where contract_id = :'contract_test_id';

-- Even an owner cannot approve their own submission. Give the organization a second active administrator first.
reset role;
update public.organization_memberships
set role = 'admin'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Self-approval must be rejected.') as self_approval_id \gset
do $test$
begin
  begin
    perform public.decide_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_approvals
       where contract_id = (select id from public.contracts where title = 'Independent support agreement')
         and status = 'pending'),
      'approved', null
    );
    raise exception 'The approval requester unexpectedly approved their own contract';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select public.cancel_contract_approval_request(:'org_a', :'self_approval_id');

-- A manager may request approval, but only a different owner/admin may decide it.
-- Restore the fixture role directly: governance-role changes are deliberately
-- excluded from the ordinary membership-management RPC.
reset role;
update public.organization_memberships
set role = 'manager'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_test_id', 'Please review the delivery schedule.') as approval_test_id \gset
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Please review this agreement.') as rejected_approval_id \gset

do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      'active'
    );
    raise exception 'A manager bypassed the approval workflow';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.decide_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_approvals
       where contract_id = (select id from public.contracts where title = 'Managed services agreement')
         and status = 'pending'),
      'approved', null
    );
    raise exception 'A manager unexpectedly decided an approval';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.decide_contract_approval(:'org_a', :'approval_test_id', 'approved', 'Approved after review.');
select public.decide_contract_approval(:'org_a', :'rejected_approval_id', 'rejected', 'Commercial terms require revision.');

select 1 / case when
  (select status = 'active' from public.contracts where id = :'contract_test_id')
  and (select status = 'approved' from public.contract_approvals where id = :'approval_test_id')
  and (select status = 'draft' from public.contracts where id = :'contract_second_id')
  and (select status = 'rejected' from public.contract_approvals where id = :'rejected_approval_id')
then 1 else 0 end;

-- Approval requests and decisions generate recipient-scoped in-app notifications.
-- Each recipient checks their own rows; RLS intentionally hides the other member's history.
select 1 / case when count(*) = 2 then 1 else 0 end
from public.user_notifications
where user_id = '10000000-0000-4000-8000-000000000001'
  and notification_type = 'contract_approval';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
-- Includes the pending-approval alert from the earlier self-approval rejection fixture.
select 1 / case when count(*) = 3 then 1 else 0 end
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and notification_type = 'contract_approval';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- Scheduled obligation reminders: upcoming, due-today and escalating overdue cases.
-- Test fixture only: exercise escalation delivery to an administrator role.
reset role;
update public.organization_memberships
set role = 'admin'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';
update public.contract_obligations
set due_date = current_date + 7
where contract_id = :'contract_test_id' and title = 'Initial delivery';
update public.contract_obligations
set due_date = current_date - 7
where contract_id = :'contract_test_id' and title = 'Service review';
insert into public.contract_obligations(
  organization_id,contract_id,title,obligation_type,due_date,responsible_user_id,created_by
) values
  (:'org_a', :'contract_test_id','Three-day reminder','milestone',current_date + 3,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','Due today reminder','milestone',current_date,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','One-day overdue reminder','milestone',current_date - 1,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001'),
  (:'org_a', :'contract_test_id','Thirty-day escalation','milestone',current_date - 30,'10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000001');

set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.process_contract_obligation_reminders(current_date) as reminder_summary \gset
reset role;
select 1 / case when
  (:'reminder_summary'::jsonb ->> 'notifications_created')::integer = 8
  and (:'reminder_summary'::jsonb ->> 'obligations_processed')::integer = 6
  and (select count(*) = 6 from public.user_notifications
       where user_id = '10000000-0000-4000-8000-000000000001'
         and notification_type in ('obligation_reminder','obligation_escalation'))
  and (select count(*) = 2 from public.user_notifications
       where user_id = '20000000-0000-4000-8000-000000000002'
         and notification_type = 'obligation_escalation')
then 1 else 0 end;

-- A second run is idempotent; the same obligation/date/threshold never spams recipients.
set role service_role;
select public.process_contract_obligation_reminders(current_date) as repeated_reminder_summary \gset
reset role;
select 1 / case when
  (:'repeated_reminder_summary'::jsonb ->> 'notifications_created')::integer = 0
  and (select count(*) = 6 from public.user_notifications
       where user_id = '10000000-0000-4000-8000-000000000001'
         and notification_type in ('obligation_reminder','obligation_escalation'))
then 1 else 0 end;

-- The scheduled processor is not callable by a normal authenticated member.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $test$
begin
  begin
    perform public.process_contract_obligation_reminders(current_date);
    raise exception 'An authenticated user unexpectedly ran the reminder scheduler';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- RLS exposes only the current user's notifications; bulk acknowledgement is also scoped.
select 1 / case when
  (select count(*) = 0 from public.user_notifications
   where user_id = '10000000-0000-4000-8000-000000000001')
  and
  (select count(*) = 2 from public.user_notifications
   where notification_type = 'obligation_escalation')
then 1 else 0 end;
select public.mark_all_user_notifications_read(:'org_a');
select 1 / case when count(*) = 0 then 1 else 0 end
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and organization_id = :'org_a' and read_at is null;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.mark_user_notification_read((
  select id from public.user_notifications
  where user_id = '10000000-0000-4000-8000-000000000001'
    and notification_type = 'obligation_reminder'
  order by created_at limit 1
));
do $test$
begin
  begin
    update public.user_notifications
    set read_at = now() + interval '365 days'
    where user_id = '10000000-0000-4000-8000-000000000001'
      and notification_type = 'obligation_reminder';
    raise exception 'An authenticated user directly changed a notification read timestamp';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
do $test$
begin
  begin
    perform public.mark_user_notification_read((
      select id from public.user_notifications
      where user_id = '20000000-0000-4000-8000-000000000002'
        and notification_type = 'obligation_escalation'
      limit 1
    ));
    raise exception 'A user acknowledged another member notification';
  exception when no_data_found then null;
  end;
end;
$test$;

reset role;
do $test$
begin
  begin
    update public.user_notifications set title = 'Tampered notification'
    where id = (
      select id from public.user_notifications
      where user_id = '10000000-0000-4000-8000-000000000001'
      limit 1
    );
    raise exception 'Notification content was unexpectedly mutable';
  exception when check_violation then null;
  end;
  begin
    delete from public.user_notifications
    where user_id = '10000000-0000-4000-8000-000000000001';
    raise exception 'Notification history was unexpectedly deletable';
  exception when check_violation then null;
  end;
end;
$test$;

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
reset role;
update public.organization_memberships
set role = 'manager'
where organization_id = :'org_a'
  and user_id = '20000000-0000-4000-8000-000000000002';

-- Do not create an approval request that no independent owner/admin can ever decide.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    perform public.request_contract_approval(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Independent support agreement'),
      'This must not become an orphaned request.'
    );
    raise exception 'A request was created without an independent active owner or administrator';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select public.request_contract_approval(:'org_a', :'contract_second_id', 'Resubmitted after revision.') as cancelled_approval_id \gset
select public.cancel_contract_approval_request(:'org_a', :'cancelled_approval_id');
select 1 / case when
  (select status = 'cancelled' from public.contract_approvals where id = :'cancelled_approval_id')
then 1 else 0 end;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');
select public.change_contract_obligation_status(
  :'org_a',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'in_progress'
);
select public.change_contract_obligation_status(
  :'org_a',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'fulfilled'
);
select public.add_contract_evidence(
  :'org_a',
  :'contract_test_id',
  (select id from public.contract_obligations where contract_id = :'contract_test_id' and title = 'Initial delivery'),
  'note',
  'Delivery receipt',
  'Signed delivery note reviewed by the organization manager'
) as contract_evidence_test_id \gset

select 1 / case when count(*) = 1
  and min(evidence_type) = 'note'
  then 1 else 0 end
from public.contract_evidence
where id = :'contract_evidence_test_id'
  and contract_id = :'contract_test_id';

select public.add_contract_evidence(
  :'org_a', :'contract_test_id', null,
  'document_reference', 'Supporting private document', :'document_id'
) as contract_document_evidence_id \gset
select 1 / case when count(*) = 1
  and bool_and(document_id = :'document_id'::uuid)
  and min(reference) = :'document_id'
  then 1 else 0 end
from public.contract_evidence
where id = :'contract_document_evidence_id'
  and organization_id = :'org_a';

-- psql variables are not expanded inside dollar-quoted PL/pgSQL blocks.
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.contract_id', :'contract_test_id', false);
select set_config('pactora.test.document_id', :'document_id', false);

-- A document that has been archived cannot be linked by a new evidence record.
update public.documents
set status = 'archived', archived_at = now()
where id = :'document_id' and organization_id = :'org_a';
do $test$
begin
  begin
    perform public.add_contract_evidence(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.contract_id')::uuid,
      null,
      'document_reference',
      'Archived private document',
      current_setting('pactora.test.document_id')
    );
    raise exception 'An archived private document was unexpectedly linked';
  exception when foreign_key_violation then null;
  end;
end;
$test$;

-- Restore the fixture after proving that archived documents reject new evidence.
-- Later stamp-output tests reuse this document and require an active target.
update public.documents
set status = 'active', archived_at = null
where id = :'document_id' and organization_id = :'org_a';
select 1 / case when count(*) = 1 and min(status) = 'active'
  then 1 else 0 end
from public.documents
where id = :'document_id' and organization_id = :'org_a';

do $test$
begin
  begin
    perform public.add_contract_evidence(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      null, 'document_reference', 'Unknown private document',
      '30000000-0000-4000-8000-000000000099'
    );
    raise exception 'An unknown private document was unexpectedly linked';
  exception when foreign_key_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 1
  and min(status) = 'fulfilled'
  and count(*) filter (where completed_by = '10000000-0000-4000-8000-000000000001') = 1
  and min(completed_at) is not null
  then 1 else 0 end
from public.contract_obligations
where contract_id = :'contract_test_id' and title = 'Initial delivery';

select 1 / case when count(*) = 9
  and count(*) filter (where event_type = 'evidence.added') = 2
  then 1 else 0 end
from public.contract_events where contract_id = :'contract_test_id';

do $test$
begin
  begin
    perform public.add_contract_evidence(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      (select id from public.contract_obligations where contract_id = (select id from public.contracts where title = 'Independent support agreement') limit 1),
      'note',
      'Cross-contract evidence',
      'This must be rejected'
    );
    raise exception 'Evidence from another contract was unexpectedly accepted';
  exception when foreign_key_violation then null;
  end;
  begin
    perform public.change_contract_obligation_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contract_obligations where contract_id = (select id from public.contracts where title = 'Managed services agreement') and title = 'Initial delivery'),
      'open'
    );
    raise exception 'A fulfilled obligation was unexpectedly reopened';
  exception when check_violation then null;
  end;
end;
$test$;

-- A manager in one organization must not read another tenant's contracts.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contracts where organization_id = :'org_b';

do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'),
      'completed'
    );
    raise exception 'A contract with an open obligation was unexpectedly completed';
  exception when check_violation then null;
  end;
end;
$test$;

-- Close every remaining open fixture through the audited lifecycle RPC before completing the contract.
select public.change_contract_obligation_status(:'org_a', o.id, 'waived')
from public.contract_obligations o
where o.contract_id = :'contract_test_id'
  and o.status in ('open','in_progress');
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_obligations
where contract_id = :'contract_test_id' and status in ('open','in_progress');
select public.change_contract_status(:'org_a', :'contract_test_id', 'completed');
reset role;
do $test$
begin
  begin
    perform public.change_contract_status(
      (select id from public.organizations where slug = 'pactora-test-org'),
      (select id from public.contracts where title = 'Managed services agreement'), 'active'
    );
    raise exception 'A completed contract was unexpectedly reopened';
  exception when invalid_parameter_value then null;
  end;
  begin
    update public.contract_events set details = '{}'::jsonb
    where contract_id = (select id from public.contracts where title = 'Managed services agreement');
    raise exception 'Contract event history unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.contract_events where contract_id = (select id from public.contracts where title = 'Managed services agreement');
    raise exception 'Contract event history unexpectedly deleted';
  exception when check_violation then null;
  end;
  begin
    update public.contract_approvals set decision_note = 'tampered'
    where contract_id = (select id from public.contracts where title = 'Independent support agreement')
      and status = 'cancelled';
    raise exception 'Contract approval history unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.contract_approvals
    where contract_id = (select id from public.contracts where title = 'Independent support agreement');
    raise exception 'Contract approval history unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;

-- Suspended members immediately lose access to their notification history and acknowledgement RPC.
reset role;
select id as suspended_notification_id
from public.user_notifications
where user_id = '20000000-0000-4000-8000-000000000002'
  and notification_type = 'obligation_escalation'
limit 1 \gset
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'suspended');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.user_notifications where organization_id = :'org_a';
select set_config('test.notification_id', :'suspended_notification_id', false);
do $test$
begin
  begin
    perform public.mark_user_notification_read(current_setting('test.notification_id')::uuid);
    raise exception 'A suspended member acknowledged a notification';
  exception when no_data_found then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');

set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contracts where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_obligations where organization_id = :'org_a';
select 1 / case when count(*) = 0 then 1 else 0 end
from public.contract_approvals where organization_id = :'org_a';
do $test$
begin
  begin
    perform public.create_contract_with_obligations(
      (select id from public.organizations where slug = 'pactora-test-org'), 'Forbidden contract', 'Unauthorized party', 'service',
      'XOF', null, current_date, null, null, null, '[]'::jsonb
    );
    raise exception 'A regular member unexpectedly created a contract';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Contract summary RPC returns exact organization-wide totals, uses the tenant timezone,
-- and cannot be used to enumerate another tenant's reporting data.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when (
  select s.total_contracts = (select count(*) from public.contracts c where c.organization_id = :'org_a')
     and s.active_contracts = (select count(*) from public.contracts c where c.organization_id = :'org_a' and c.status = 'active')
     and s.open_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress'))
     and s.due_soon_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress') and o.due_date between s.as_of_date and s.as_of_date + 7)
     and s.overdue_obligations = (select count(*) from public.contract_obligations o join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id where o.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress') and o.due_date < s.as_of_date)
  from public.get_contract_register_summary(:'org_a') s
) then 1 else 0 end;

select set_config('pactora.test.org_b', :'org_b', false);
-- A manager in org A cannot read the summary for unrelated org B.
do $test$
begin
  begin
    perform public.get_contract_register_summary(current_setting('pactora.test.org_b')::uuid);
    raise exception 'A manager unexpectedly read another tenant summary';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Priority obligations are organization-wide and must not depend on the visible register page.
select set_config('pactora.test.org_a', :'org_a', false);
select 1 / case when (
  select count(*) <= 8
     and coalesce(bool_and(p.due_date <= p.as_of_date + 7), true)
     and coalesce(bool_and(c.organization_id = :'org_a' and c.status = 'active' and o.status in ('open','in_progress')), true)
  from public.get_contract_priority_obligations(:'org_a') p
  join public.contracts c on c.id = p.contract_id
  join public.contract_obligations o on o.id = p.obligation_id and o.contract_id = p.contract_id
) then 1 else 0 end;

do $test$
declare
  expected_ids uuid[];
  actual_ids uuid[];
begin
  select coalesce(array_agg(q.id order by q.id), array[]::uuid[]) into expected_ids
  from (
    select o.id
    from public.contract_obligations o
    join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id
    join public.organizations g on g.id = o.organization_id
    where o.organization_id = current_setting('pactora.test.org_a')::uuid
      and c.status = 'active' and o.status in ('open','in_progress')
      and o.due_date is not null
      and o.due_date <= (now() at time zone g.timezone)::date + 7
    order by o.due_date asc, o.created_at asc, o.id asc
    limit 8
  ) q;
  select coalesce(array_agg(p.obligation_id order by p.obligation_id), array[]::uuid[]) into actual_ids
  from public.get_contract_priority_obligations(current_setting('pactora.test.org_a')::uuid) p;
  if expected_ids is distinct from actual_ids then
    raise exception 'Contract priority RPC did not return the exact top-eight obligations';
  end if;
  begin
    perform public.get_contract_priority_obligations(current_setting('pactora.test.org_b')::uuid);
    raise exception 'A manager unexpectedly read another tenant priority queue';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Link-preview quota is atomic, user-scoped and unavailable for direct table access.
do $test$
declare
  attempt integer;
begin
  for attempt in 1..30 loop
    if not public.consume_link_preview_quota(30) then
      raise exception 'Link-preview quota was exhausted before request 30';
    end if;
  end loop;
  if public.consume_link_preview_quota(30) then
    raise exception 'Link-preview quota allowed request 31';
  end if;

  -- Image quota is independent: exhausting metadata requests does not block image requests.
  for attempt in 1..100 loop
    if not public.consume_link_preview_image_quota(100) then
      raise exception 'Image proxy quota was exhausted before request %', attempt;
    end if;
  end loop;
  if public.consume_link_preview_image_quota(100) then
    raise exception 'Image proxy quota allowed request 101';
  end if;

  begin
    perform 1 from public.link_preview_image_usage;
    raise exception 'Authenticated role unexpectedly read image proxy quota records';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.link_preview_cache;
    raise exception 'Authenticated role unexpectedly read the service-only link preview cache';
  exception when insufficient_privilege then null;
  end;
  begin
    perform 1 from public.link_preview_usage;
    raise exception 'Authenticated role unexpectedly read link preview quota records';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Link-preview retention deletes expired cache and old quota rows in bounded batches.
reset role;
insert into public.link_preview_cache (
  organization_id, url_hash, requested_url, final_url, title, description, site_name, fetched_at, expires_at
) values
  (:'org_a', repeat('a', 64), 'https://expired.example.test', 'https://expired.example.test', 'Expired', '', '', now() - interval '2 days', now() - interval '1 day'),
  (:'org_a', repeat('b', 64), 'https://fresh.example.test', 'https://fresh.example.test', 'Fresh', '', '', now(), now() + interval '1 day');

insert into public.link_preview_usage (user_id, period_start, request_count, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 120, 2, now()),
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 5, 3, now());

insert into public.link_preview_image_usage (user_id, period_start, request_count, updated_at)
values
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 120, 4, now()),
  ('10000000-0000-4000-8000-000000000001', timezone('UTC', now())::date - 5, 5, now());

set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
do $test$
begin
  begin
    perform public.cleanup_link_preview_data(100, 90, 100);
    raise exception 'Authenticated user unexpectedly ran link preview retention';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select 1 / case when cache_rows_deleted = 1 and usage_rows_deleted = 2 then 1 else 0 end
from public.cleanup_link_preview_data(100, 90, 100);

reset role;
select 1 / case when
  not exists (select 1 from public.link_preview_cache where url_hash = repeat('a', 64))
  and exists (select 1 from public.link_preview_cache where url_hash = repeat('b', 64))
  and not exists (
    select 1 from public.link_preview_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 120
  )
  and exists (
    select 1 from public.link_preview_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 5
  )
  and not exists (
    select 1 from public.link_preview_image_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 120
  )
  and exists (
    select 1 from public.link_preview_image_usage
    where user_id = '10000000-0000-4000-8000-000000000001'
      and period_start = timezone('UTC', now())::date - 5
  )
then 1 else 0 end;


-- Single-flight link preview fetch locks are atomic, tenant-scoped and owner-released.
reset role;
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.org_b', :'org_b', false);
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
do $test$
declare
  first_owner uuid := '20000000-0000-4000-8000-000000000001';
  second_owner uuid := '20000000-0000-4000-8000-000000000002';
  test_hash text := repeat('c', 64);
begin
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner, 15) then
    raise exception 'First link preview fetch lock was not acquired';
  end if;
  if public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner, 15) then
    raise exception 'Concurrent duplicate link preview fetch lock was acquired';
  end if;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_b')::uuid, test_hash, second_owner, 15) then
    raise exception 'A separate tenant could not acquire its own fetch lock';
  end if;
  if public.release_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner) then
    raise exception 'A non-owner released another request fetch lock';
  end if;
  if not public.release_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner) then
    raise exception 'Lock owner could not release its fetch lock';
  end if;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, second_owner, 15) then
    raise exception 'Released link preview fetch lock could not be reacquired';
  end if;
  update public.link_preview_fetch_locks
  set lease_expires_at = now() - interval '1 second'
  where organization_id = current_setting('pactora.test.org_a')::uuid and url_hash = test_hash;
  if not public.acquire_link_preview_fetch_lock(current_setting('pactora.test.org_a')::uuid, test_hash, first_owner, 15) then
    raise exception 'Expired link preview fetch lease could not be recovered';
  end if;
  if exists (
    select 1 from public.link_preview_fetch_locks
    where organization_id = current_setting('pactora.test.org_a')::uuid and url_hash = test_hash and owner_token <> first_owner
  ) then
    raise exception 'Expired fetch lease was not reassigned to the new owner';
  end if;
end;
$test$;
reset role;


-- Procurement: independent approval, ordered receiving, append-only receipts and role boundaries.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.update_org_member(:'org_a','20000000-0000-4000-8000-000000000002','manager','active');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
insert into public.business_contacts (organization_id,kind,display_name,created_by)
values (:'org_a','supplier','Procurement Integration Supplier',auth.uid())
returning id as procurement_supplier_id \gset
select public.create_purchase_order(
  :'org_a', :'procurement_supplier_id', 'Integration test purchase order', 'XOF',
  current_date, current_date + 7, 'Procurement integration test',
  '[{"description":"Test item","quantity":2.5,"unit_price_minor":10000,"tax_rate":18}]'::jsonb
) as procurement_order_id \gset
select 1 / case when count(*)=1 and min(order_number) ~ '^BC-[0-9]{4}-[0-9]{5}$'
  and min(total_minor)=29500 and min(status)='draft'
  then 1 else 0 end
from public.purchase_orders where id=:'procurement_order_id';
select public.submit_purchase_order(:'org_a',:'procurement_order_id');
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.purchase_order_id', :'procurement_order_id', false);
do $test$
begin
  begin
    perform public.approve_purchase_order(current_setting('pactora.test.org_a')::uuid,current_setting('pactora.test.purchase_order_id')::uuid);
    raise exception 'The purchase order creator unexpectedly approved their own order';
  exception when check_violation then null;
  end;
end;
$test$;
reset role;
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.purchase_order_id', :'procurement_order_id', false);
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.approve_purchase_order(:'org_a',:'procurement_order_id');
select public.issue_purchase_order(:'org_a',:'procurement_order_id');
select 1 / case when count(*)=1 and min(status)='issued' and bool_and(approved_by='10000000-0000-4000-8000-000000000001'::uuid)
  then 1 else 0 end from public.purchase_orders where id=:'procurement_order_id';
select public.record_goods_receipt(
  :'org_a',:'procurement_order_id',current_date,'First partial delivery',
  (select jsonb_build_array(jsonb_build_object('line_id',id,'quantity',1.0)) from public.purchase_order_lines where purchase_order_id=:'procurement_order_id' limit 1)
);

select 1 / case when count(*)=1 and min(status)='partially_received' then 1 else 0 end
from public.purchase_orders where id=:'procurement_order_id';
select public.record_goods_receipt(
  :'org_a',:'procurement_order_id',current_date,'Final delivery',
  (select jsonb_build_array(jsonb_build_object('line_id',id,'quantity',1.5)) from public.purchase_order_lines where purchase_order_id=:'procurement_order_id' limit 1)
);
select 1 / case when count(*)=1 and min(status)='received' then 1 else 0 end
from public.purchase_orders where id=:'procurement_order_id';
do $test$
begin
  begin
    perform public.record_goods_receipt(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      current_date,null,
      (select jsonb_build_array(jsonb_build_object('line_id',id,'quantity',0.1))
       from public.purchase_order_lines where purchase_order_id=current_setting('pactora.test.purchase_order_id')::uuid limit 1)
    );
    raise exception 'An additional receipt was accepted after the order was fully received';
  exception when check_violation then null;
  end;
end;
$test$;
reset role;
do $test$
begin
  begin
    update public.goods_receipts set notes='tampered' where purchase_order_id=current_setting('pactora.test.purchase_order_id')::uuid;
    raise exception 'Goods receipt history was mutable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;


-- Supplier RFQ: multi-supplier invitation, complete comparable offers and atomic award to a draft purchase order.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
insert into public.business_contacts(organization_id,kind,display_name,created_by)
values(:'org_a','supplier','RFQ Integration Supplier B',auth.uid())
returning id as rfq_supplier_b \gset
select public.create_supplier_rfq(
 :'org_a','Integration RFQ','Compare two supplier offers','XOF',current_date+14,
 array[:'procurement_supplier_id'::uuid,:'rfq_supplier_b'::uuid],
 '[{"description":"RFQ test item","quantity":2.5}]'::jsonb
) as rfq_test_id \gset
select public.issue_supplier_rfq(:'org_a',:'rfq_test_id');
select public.record_supplier_rfq_quote(
 :'org_a',:'rfq_test_id',:'procurement_supplier_id','QUOTE-A',5,current_date+30,'Higher offer',
 (select jsonb_build_array(jsonb_build_object('rfq_line_id',id,'unit_price_minor',12000,'tax_rate',18))
  from public.supplier_rfq_lines where rfq_id=:'rfq_test_id' limit 1)
) as rfq_quote_a \gset
select public.record_supplier_rfq_quote(
 :'org_a',:'rfq_test_id',:'rfq_supplier_b','QUOTE-B',3,current_date+30,'Lower offer',
 (select jsonb_build_array(jsonb_build_object('rfq_line_id',id,'unit_price_minor',10000,'tax_rate',18))
  from public.supplier_rfq_lines where rfq_id=:'rfq_test_id' limit 1)
) as rfq_quote_b \gset
select 1 / case when
 (select count(*) from public.supplier_rfq_quotes where rfq_id=:'rfq_test_id')=2
 and (select total_minor from public.supplier_rfq_quotes where id=:'rfq_quote_a')=35400
 and (select total_minor from public.supplier_rfq_quotes where id=:'rfq_quote_b')=29500
then 1 else 0 end;
select public.award_supplier_rfq_quote(:'org_a',:'rfq_test_id',:'rfq_quote_b',current_date,current_date+3,'Created from winning offer') as rfq_awarded_po \gset
select 1 / case when
 (select status from public.supplier_rfqs where id=:'rfq_test_id')='awarded'
 and (select awarded_quote_id from public.supplier_rfqs where id=:'rfq_test_id')=:'rfq_quote_b'::uuid
 and (select status from public.supplier_rfq_quotes where id=:'rfq_quote_b')='selected'
 and (select status from public.supplier_rfq_quotes where id=:'rfq_quote_a')='declined'
 and (select status from public.purchase_orders where id=:'rfq_awarded_po')='draft'
 and (select supplier_contact_id from public.purchase_orders where id=:'rfq_awarded_po')=:'rfq_supplier_b'::uuid
 and (select total_minor from public.purchase_orders where id=:'rfq_awarded_po')=29500
then 1 else 0 end;
do $test$
begin
 begin
  insert into public.supplier_rfqs(organization_id,rfq_number,title,currency,created_by)
  values(current_setting('pactora.test.org_a')::uuid,'RFQ-DIRECT-TEST','Direct write test','XOF',auth.uid());
  raise exception 'Authenticated user directly inserted an RFQ row';
 exception when insufficient_privilege then null;
 end;
end;
$test$;
reset role;




-- Stamp application evidence: only managers may atomically register a stamped output version.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select gen_random_uuid() as stamp_asset_id \gset
select gen_random_uuid() as stamp_output_version_id \gset
select set_config('pactora.test.stamp_asset_id', :'stamp_asset_id', false);
do $test$
begin
  begin
    insert into public.stamp_assets (
      id, organization_id, name, storage_path, mime_type, byte_size, checksum_sha256, created_by
    ) values (
      current_setting('pactora.test.stamp_asset_id')::uuid,
      (select id from public.organizations where slug = 'pactora-test-org'),
      'Invalid checksum seal',
      (select id::text from public.organizations where slug = 'pactora-test-org') || '/' ||
        current_setting('pactora.test.stamp_asset_id') || '/stamp.png',
      'image/png', 128, 'not-a-digest', auth.uid()
    );
    raise exception 'A stamp asset with a malformed checksum was accepted';
  exception when check_violation then null;
  end;
end;
$test$;
insert into storage.objects (bucket_id, name)
values ('pactora-private-stamps', :'org_a' || '/' || :'stamp_asset_id' || '/stamp.png');
insert into public.stamp_assets (
  id, organization_id, name, storage_path, mime_type, byte_size, checksum_sha256, created_by
) values (
  :'stamp_asset_id', :'org_a', 'Integration seal',
  :'org_a' || '/' || :'stamp_asset_id' || '/stamp.png',
  'image/png', 128, repeat('b', 64), auth.uid()
);
insert into storage.objects (bucket_id, name)
values (
  'pactora-private-documents',
  :'org_a' || '/' || :'document_id' || '/' || :'stamp_output_version_id' || '/document-cachets-v2.pdf'
);
select set_config('pactora.stamp_org', :'org_a', false);
select set_config('pactora.stamp_document', :'document_id', false);
select set_config('pactora.stamp_source_version', :'version_id', false);
select set_config('pactora.stamp_output_version', :'stamp_output_version_id', false);
select set_config('pactora.stamp_storage_path', :'org_a' || '/' || :'document_id' || '/' || :'stamp_output_version_id' || '/document-cachets-v2.pdf', false);

-- Restore the ordinary member role after earlier manager-only procurement tests.
select public.update_org_member(:'org_a', '20000000-0000-4000-8000-000000000002', 'member', 'active');

-- A regular member cannot register a stamp application, even with a valid object path.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
do $test$
begin
  begin
    perform * from public.register_stamp_application(
      current_setting('pactora.stamp_org')::uuid,
      current_setting('pactora.stamp_document')::uuid,
      current_setting('pactora.stamp_source_version')::uuid,
      current_setting('pactora.stamp_output_version')::uuid,
      current_setting('pactora.stamp_storage_path'),
      'document-cachets-v2.pdf',
      2048,
      repeat('c', 64),
      jsonb_build_array(jsonb_build_object(
        'stamp_id', current_setting('pactora.test.stamp_asset_id', true),
        'stamp_name', 'Integration seal',
        'stamp_sha256', repeat('b', 64),
        'page_number', 1, 'x', 0.1, 'y', 0.2, 'width', 0.2, 'height', 0.15, 'rotation', 0
      ))
    );
    raise exception 'A regular member unexpectedly registered stamp evidence';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select set_config('pactora.test.stamp_asset_id', :'stamp_asset_id', false);

-- The RPC refuses a placement snapshot whose digest disagrees with the registered asset.
do $test$
begin
  begin
    perform * from public.register_stamp_application(
      current_setting('pactora.stamp_org')::uuid,
      current_setting('pactora.stamp_document')::uuid,
      current_setting('pactora.stamp_source_version')::uuid,
      current_setting('pactora.stamp_output_version')::uuid,
      current_setting('pactora.stamp_storage_path'),
      'document-cachets-v2.pdf',
      2048,
      repeat('c', 64),
      jsonb_build_array(jsonb_build_object(
        'stamp_id', current_setting('pactora.test.stamp_asset_id'),
        'stamp_name', 'Integration seal',
        'stamp_sha256', repeat('d', 64),
        'page_number', 1, 'x', 0.1, 'y', 0.2, 'width', 0.2, 'height', 0.15, 'rotation', 0
      ))
    );
    raise exception 'A mismatched stamp checksum was accepted';
  exception when check_violation then null;
  end;
end;
$test$;

select version_number as stamp_output_version_number, application_id as stamp_application_id
from public.register_stamp_application(
  :'org_a',
  :'document_id',
  :'version_id',
  :'stamp_output_version_id',
  :'org_a' || '/' || :'document_id' || '/' || :'stamp_output_version_id' || '/document-cachets-v2.pdf',
  'document-cachets-v2.pdf',
  2048,
  repeat('c', 64),
  jsonb_build_array(jsonb_build_object(
    'stamp_id', :'stamp_asset_id',
    'stamp_name', 'Integration seal',
    'stamp_sha256', repeat('b', 64),
    'page_number', 1, 'x', 0.1, 'y', 0.2, 'width', 0.2, 'height', 0.15, 'rotation', 0
  ))
) \gset
select set_config('pactora.test.stamp_application_id', :'stamp_application_id', false);

select 1 / case when count(*) = 1
  and min(version_number) = 2
  and min(checksum_sha256) = repeat('c', 64)
  then 1 else 0 end
from public.document_versions where id = :'stamp_output_version_id';
select 1 / case when count(*) = 1
  and bool_and(source_version_id = :'version_id'::uuid)
  and bool_and(output_version_id = :'stamp_output_version_id'::uuid)
  and min(placement_count) = 1
  and min(source_checksum_sha256) = repeat('a', 64)
  and min(output_checksum_sha256) = repeat('c', 64)
  then 1 else 0 end
from public.document_stamp_applications where id = :'stamp_application_id';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where organization_id = :'org_a'
  and action = 'stamp.applied_to_document'
  and entity_id = :'stamp_application_id'::uuid;

-- Even a privileged SQL session cannot alter or remove application evidence.
reset role;
do $test$
begin
  begin
    update public.document_stamp_applications
    set placement_count = 2
    where id = current_setting('pactora.test.stamp_application_id', true)::uuid;
    raise exception 'Stamp application evidence was mutable';
  exception when check_violation then null;
  end;
end;
$test$;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);





-- Supplier RFQ: multi-supplier issue, complete comparable offers and atomic award-to-order.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
insert into public.business_contacts (organization_id,kind,display_name,created_by)
values (:'org_a','supplier','RFQ Integration Supplier A',auth.uid())
returning id as rfq_supplier_a \gset
insert into public.business_contacts (organization_id,kind,display_name,created_by)
values (:'org_a','supplier','RFQ Integration Supplier B',auth.uid())
returning id as rfq_supplier_b \gset
select public.create_supplier_rfq(
 :'org_a','RFQ integration test','Two-supplier comparison','XOF',current_date+7,
 array[:'rfq_supplier_a'::uuid, :'rfq_supplier_b'::uuid],
 '[{"description":"Integration item A","quantity":2},{"description":"Integration item B","quantity":3}]'::jsonb
) as rfq_id \gset
select public.issue_supplier_rfq(:'org_a',:'rfq_id');
select id as rfq_line_a from public.supplier_rfq_lines where rfq_id=:'rfq_id' and position=1 \gset
select id as rfq_line_b from public.supplier_rfq_lines where rfq_id=:'rfq_id' and position=2 \gset
select public.record_supplier_rfq_quote(
 :'org_a',:'rfq_id',:'rfq_supplier_a','A-QUOTE',5,current_date+14,'First complete offer',
 jsonb_build_array(
  jsonb_build_object('rfq_line_id',:'rfq_line_a','unit_price_minor',10000,'tax_rate',18),
  jsonb_build_object('rfq_line_id',:'rfq_line_b','unit_price_minor',5000,'tax_rate',18)
 )
) as rfq_quote_a \gset
select public.record_supplier_rfq_quote(
 :'org_a',:'rfq_id',:'rfq_supplier_b','B-QUOTE',8,current_date+14,'Second complete offer',
 jsonb_build_array(
  jsonb_build_object('rfq_line_id',:'rfq_line_a','unit_price_minor',12000,'tax_rate',18),
  jsonb_build_object('rfq_line_id',:'rfq_line_b','unit_price_minor',4000,'tax_rate',18)
 )
) as rfq_quote_b \gset
select 1 / case when
 (select total_minor=41300 and subtotal_minor=35000 and tax_minor=6300
  from public.supplier_rfq_quotes where id=:'rfq_quote_a')
 and (select total_minor=42480 from public.supplier_rfq_quotes where id=:'rfq_quote_b')
 and (select count(*)=2 from public.supplier_rfq_quote_lines where quote_id=:'rfq_quote_a')
 and (select response_status='quoted' from public.supplier_rfq_suppliers
  where rfq_id=:'rfq_id' and supplier_contact_id=:'rfq_supplier_a')
then 1 else 0 end;
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.rfq_id', :'rfq_id', false);
select set_config('pactora.test.rfq_supplier_a', :'rfq_supplier_a', false);
select set_config('pactora.test.rfq_quote_a', :'rfq_quote_a', false);
do $test$
begin
 begin
  perform public.record_supplier_rfq_quote(
   current_setting('pactora.test.org_a')::uuid,
   current_setting('pactora.test.rfq_id')::uuid,
   current_setting('pactora.test.rfq_supplier_a')::uuid,
   'DUPLICATE',1,current_date+1,null,
   (select jsonb_agg(jsonb_build_object('rfq_line_id',id,'unit_price_minor',100,'tax_rate',0))
    from public.supplier_rfq_lines where rfq_id=current_setting('pactora.test.rfq_id')::uuid)
  );
  raise exception 'A supplier submitted two offers for one RFQ';
 exception when unique_violation then null;
 end;
end;
$test$;
reset role;
do $test$
begin
 begin
  update public.supplier_rfq_quotes set quote_reference='TAMPERED'
  where id=current_setting('pactora.test.rfq_quote_a')::uuid;
  raise exception 'Submitted RFQ offer terms were mutable';
 exception when sqlstate '55000' then null;
 end;
 begin
  delete from public.supplier_rfq_quote_lines
  where quote_id=current_setting('pactora.test.rfq_quote_a')::uuid;
  raise exception 'RFQ quote line history was deletable';
 exception when sqlstate '55000' then null;
 end;
end;
$test$;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}', false);
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.rfq_id', :'rfq_id', false);
select set_config('pactora.test.rfq_supplier_a', :'rfq_supplier_a', false);
select set_config('pactora.test.rfq_quote_a', :'rfq_quote_a', false);
select public.award_supplier_rfq_quote(
 :'org_a',:'rfq_id',:'rfq_quote_a',current_date,current_date+10,'Awarded through RFQ integration test'
) as rfq_awarded_order_id \gset
select 1 / case when
 (select status='awarded' and awarded_quote_id=:'rfq_quote_a'::uuid
  and purchase_order_id=:'rfq_awarded_order_id'::uuid from public.supplier_rfqs where id=:'rfq_id')
 and (select status='selected' from public.supplier_rfq_quotes where id=:'rfq_quote_a')
 and (select status='declined' from public.supplier_rfq_quotes where id=:'rfq_quote_b')
 and (select status='draft' and total_minor=41300 from public.purchase_orders where id=:'rfq_awarded_order_id')
then 1 else 0 end;
do $test$
begin
 begin
  insert into public.supplier_rfqs(organization_id,rfq_number,title,currency,created_by)
  values(current_setting('pactora.test.org_a')::uuid,'RFQ-FORBIDDEN','Direct write','XOF',auth.uid());
  raise exception 'Authenticated user directly inserted an RFQ row';
 exception when insufficient_privilege then null;
 end;
end;
$test$;
reset role;




-- Bank reconciliation fixture: two real incoming payment movements on a dedicated account.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_cash_account(
  :'org_a', 'Reconciliation test bank', 'bank', 'XOF', 0, current_date - 30
) as reconciliation_bank_account_id \gset
select public.create_sales_document_with_lines(
  :'org_a', :'commercial_contact_id', 'AUTO', 'invoice', 'XOF',
  current_date, current_date + 14, 'Bank reconciliation payment fixture',
  '[{"description":"Reconciliation test receipt","quantity":1,"unit_price_minor":500,"tax_rate":0}]'::jsonb
) as reconciliation_invoice_id \gset
update public.sales_documents set status='sent' where id=:'reconciliation_invoice_id';
insert into public.sales_payments(
  organization_id,sales_document_id,amount_minor,currency,payment_date,method,recorded_by,account_id
) values (
  :'org_a',:'reconciliation_invoice_id',400,'XOF',current_date,'bank_transfer',auth.uid(),:'reconciliation_bank_account_id'
) returning id as reconciliation_payment_one_id \gset
insert into public.sales_payments(
  organization_id,sales_document_id,amount_minor,currency,payment_date,method,recorded_by,account_id
) values (
  :'org_a',:'reconciliation_invoice_id',100,'XOF',current_date,'bank_transfer',auth.uid(),:'reconciliation_bank_account_id'
) returning id as reconciliation_payment_two_id \gset

-- Bank statement reconciliation: statement evidence must match every real ledger movement exactly.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_cash_reconciliation(
  :'org_a',  :'reconciliation_bank_account_id', current_date, current_date, 0, 500, 'XOF'
) as bank_reconciliation_id \gset
select set_config('pactora.test.bank_reconciliation_id', :'bank_reconciliation_id', false);
select set_config('pactora.test.reconciliation_bank_account_id', :'reconciliation_bank_account_id', false);
select set_config('pactora.test.reconciliation_payment_one_id', :'reconciliation_payment_one_id', false);
select public.add_cash_reconciliation_line(
  :'org_a', :'bank_reconciliation_id', current_date, 'Customer payment 1', 'BANK-PAYMENT-001',
  'in', 400, 'XOF', 'statement-payment-001'
) as bank_reconciliation_line_one_id \gset
select public.add_cash_reconciliation_line(
  :'org_a', :'bank_reconciliation_id', current_date, 'Customer payment 2', 'BANK-PAYMENT-002',
  'in', 100, 'XOF', 'statement-payment-002'
) as bank_reconciliation_line_two_id \gset
select set_config('pactora.test.bank_reconciliation_line_two_id', :'bank_reconciliation_line_two_id', false);
-- Suggestions are ranked and explainable, but never mutate either side of the ledger.
select 1 / case when exists (
  select 1 from public.suggest_cash_reconciliation_matches(:'org_a')
  where line_id=:'bank_reconciliation_line_one_id'
    and movement_id= :'reconciliation_payment_one_id'
    and source_type='sales_payment'
    and confidence_score=100 and matchable=true
    and reasons @> array['Date identique','Reste identique','Sens identique','Devise identique']::text[]
) then 1 else 0 end;

select public.match_cash_reconciliation_line(
  :'org_a', :'bank_reconciliation_line_one_id', 'sales_payment',  :'reconciliation_payment_one_id'
);
do $test$
declare duplicate_line_id uuid;
begin
  begin
    -- Try to allocate a movement whose available amount has already been exhausted.
    duplicate_line_id := public.add_cash_reconciliation_line(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.bank_reconciliation_id')::uuid,
      current_date, 'Duplicate movement attempt', 'BANK-REFUND-DUPLICATE',
      'in', 400, 'XOF', 'statement-line-duplicate'
    );
    perform public.match_cash_reconciliation_line(
      current_setting('pactora.test.org_a')::uuid,
      duplicate_line_id,
      'sales_payment',
      current_setting('pactora.test.reconciliation_payment_one_id')::uuid
    );
    raise exception 'One ledger movement was matched to two statement lines';
  exception when check_violation or unique_violation then null;
  end;
end;
$test$;
-- Suggestions rank exact candidates, exclude already matched movements, and never auto-match.
select 1 / case when exists (
  select 1 from public.suggest_cash_reconciliation_matches(:'org_a') suggestion
  where suggestion.line_id=:'bank_reconciliation_line_two_id'
    and suggestion.movement_id= :'reconciliation_payment_two_id'
    and suggestion.confidence_score=100 and suggestion.matchable=true
) then 1 else 0 end;
select 1 / case when not exists (
  select 1 from public.suggest_cash_reconciliation_matches(:'org_a') suggestion
  where suggestion.line_id=:'bank_reconciliation_line_two_id'
    and suggestion.movement_id= :'reconciliation_payment_one_id'
) then 1 else 0 end;
select 1 / case when (
  select matched_source_type is null from public.cash_reconciliation_lines
  where id=:'bank_reconciliation_line_two_id'
) then 1 else 0 end;
select public.match_cash_reconciliation_line(
  :'org_a', :'bank_reconciliation_line_two_id', 'sales_payment',  :'reconciliation_payment_two_id'
);
select public.close_cash_reconciliation(:'org_a', :'bank_reconciliation_id');
select 1 / case when count(*)=1 and min(status)='closed' and min(matched_count)=2
  and min(unmatched_count)=0 and min(ledger_closing_balance_minor)=500 and min(difference_minor)=0
then 1 else 0 end
from public.cash_reconciliations where id=:'bank_reconciliation_id';
select 1 / case when count(*)=2 and count(*) filter(where matched_source_type='sales_payment')=2
then 1 else 0 end
from public.cash_reconciliation_lines where reconciliation_id=:'bank_reconciliation_id';
do $test$
begin
  begin
    perform public.add_cash_reconciliation_line(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.bank_reconciliation_id')::uuid,
      current_date,'Late line',null,'in',1,'XOF',null
    );
    raise exception 'A statement line was added after reconciliation closure';
  exception when sqlstate '55000' then null;
  end;
  begin
    perform public.create_cash_reconciliation(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.reconciliation_bank_account_id')::uuid,
      current_date,current_date,0,500,'XOF'
    );
    raise exception 'An overlapping closed reconciliation period was accepted';
  exception when exclusion_violation then null;
  end;
end;
$test$;


-- CSV import is atomic, idempotent for repeated source rows, and never creates ledger movements.
select public.create_cash_reconciliation(
  :'org_a',  :'reconciliation_bank_account_id', current_date - 1, current_date - 1, 0, 500, 'XOF'
) as bank_csv_reconciliation_id \gset
select set_config('pactora.test.bank_csv_reconciliation_id', :'bank_csv_reconciliation_id', false);
select count(*)::text as csv_movement_count_before
from public.cash_account_movements where organization_id=:'org_a' \gset
select set_config('pactora.test.csv_movement_count_before', :'csv_movement_count_before', false);
select public.import_cash_reconciliation_lines(
  :'org_a', :'bank_csv_reconciliation_id',
  jsonb_build_array(
    jsonb_build_object('transaction_date',(current_date - 1)::text,'description','CSV transfer one',
      'external_reference','CSV-BANK-001','direction','in','amount_minor','300','currency','XOF','source_line_key','csv-row-001'),
    jsonb_build_object('transaction_date',(current_date - 1)::text,'description','CSV transfer two',
      'external_reference','CSV-BANK-002','direction','in','amount_minor','200','currency','XOF','source_line_key','csv-row-002')
  )
) as csv_imported_count \gset
select 1 / case when :'csv_imported_count'::integer=2 then 1 else 0 end;
do $test$
begin
  begin
    perform public.import_cash_reconciliation_lines(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.bank_csv_reconciliation_id')::uuid,
      jsonb_build_array(
        jsonb_build_object('transaction_date',(current_date - 1)::text,'description','Would be partial',
          'external_reference','CSV-BANK-003','direction','in','amount_minor','100','currency','XOF','source_line_key','csv-row-003'),
        jsonb_build_object('transaction_date',(current_date - 1)::text,'description','Invalid row',
          'external_reference','CSV-BANK-004','direction','side','amount_minor','100','currency','XOF','source_line_key','csv-row-004')
      )
    );
    raise exception 'CSV import partially inserted invalid rows';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.import_cash_reconciliation_lines(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.bank_csv_reconciliation_id')::uuid,
      jsonb_build_array(
        jsonb_build_object('transaction_date',(current_date - 1)::text,'description','Duplicate import',
          'external_reference','CSV-BANK-001','direction','in','amount_minor','300','currency','XOF','source_line_key','csv-row-001')
      )
    );
    raise exception 'Repeated CSV source rows were imported twice';
  exception when unique_violation then null;
  end;
end;
$test$;
select 1 / case when count(*)=2 then 1 else 0 end
from public.cash_reconciliation_lines where reconciliation_id=:'bank_csv_reconciliation_id';
select 1 / case when count(*)=:'csv_movement_count_before'::bigint then 1 else 0 end
from public.cash_account_movements where organization_id=:'org_a';
select set_config('pactora.test.bank_csv_reconciliation_id', :'bank_csv_reconciliation_id', false);
do $test$
begin
  if (select count(*) from public.cash_account_movements where organization_id=current_setting('pactora.test.org_a')::uuid)
    <> current_setting('pactora.test.csv_movement_count_before')::bigint then
    raise exception 'CSV statement import created a cash ledger movement';
  end if;
end;
$test$;

-- A regular member and an unrelated user cannot read or mutate reconciliation evidence.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);
select 1 / case when count(*)=0 then 1 else 0 end
from public.cash_reconciliations where id=:'bank_reconciliation_id';
do $test$
begin
  if has_table_privilege('authenticated','public.cash_reconciliations','INSERT')
    or has_table_privilege('authenticated','public.cash_reconciliation_lines','UPDATE') then
    raise exception 'Authenticated users have direct reconciliation write privileges';
  end if;
  begin
    perform public.close_cash_reconciliation(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.bank_reconciliation_id')::uuid
    );
    raise exception 'A regular member closed a bank reconciliation';
  exception when insufficient_privilege then null;
  end;
  begin
    perform * from public.suggest_cash_reconciliation_matches(
      current_setting('pactora.test.org_a')::uuid
    );
    raise exception 'A regular member read privileged bank reconciliation suggestions';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when count(*)=0 then 1 else 0 end
from public.cash_reconciliation_lines where reconciliation_id=:'bank_reconciliation_id';
reset role;




-- Bank reconciliation evidence is linked to an existing private document version, never copied to a public bucket.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_cash_reconciliation(
  :'org_a',  :'reconciliation_bank_account_id', current_date + 1, current_date + 1, 500, 500, 'XOF'
) as evidence_reconciliation_id \gset
select public.attach_cash_reconciliation_document(
  :'org_a', :'evidence_reconciliation_id', null, :'version_id', 'Relevé bancaire signé'
) as reconciliation_evidence_id \gset
select 1 / case when exists (
  select 1 from public.cash_reconciliation_evidence e
  join public.document_versions v on v.id=e.document_version_id and v.organization_id=e.organization_id
  where e.id=:'reconciliation_evidence_id'
    and e.reconciliation_id=:'evidence_reconciliation_id'
    and e.label='Relevé bancaire signé'
) then 1 else 0 end;

-- A discrepancy is a documented investigation only; resolving it never creates a cash movement.
select public.open_cash_reconciliation_discrepancy(
  :'org_a', :'evidence_reconciliation_id', null, 'bank_fee',
  'Frais bancaires à vérifier', 'Le relevé mentionne des frais sans mouvement correspondant dans le journal.'
) as reconciliation_discrepancy_id \gset
select public.resolve_cash_reconciliation_discrepancy(
  :'org_a', :'reconciliation_discrepancy_id', 'resolved',
  'Vérification terminée ; l’écriture correspondante doit être enregistrée dans le journal de trésorerie avant tout rapprochement.'
);
select 1 / case when exists (
  select 1 from public.cash_reconciliation_discrepancies
  where id=:'reconciliation_discrepancy_id' and status='resolved'
    and resolved_by=auth.uid() and char_length(resolution_note)>=3
) then 1 else 0 end;
select 1 / case when not exists (
  select 1 from public.cash_account_movements
  where organization_id=:'org_a' and account_id= :'reconciliation_bank_account_id'
    and movement_date=current_date + 1
) then 1 else 0 end;

-- Evidence and discrepancy tables are read-only to the browser; writes go through validated RPCs.
do $test$
begin
  begin
    insert into public.cash_reconciliation_discrepancies(
      organization_id,reconciliation_id,category,title,details,created_by
    ) values (
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.bank_reconciliation_id')::uuid,
      'other','Direct write denied','This insert must be rejected',auth.uid()
    );
    raise exception 'A direct browser discrepancy insert was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$test$;


-- Personal finance journal changes are captured in a private append-only audit trail.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
insert into public.personal_financial_entries(
  user_id,entry_type,amount_minor,currency_code,category,description,payment_method,occurred_on
) values (
  auth.uid(),'expense',1250,'XOF','Test audit','Avant modification','cash',current_date
) returning id as personal_audit_entry_id \gset
update public.personal_financial_entries
set amount_minor=1500, description='Après modification'
where id=:'personal_audit_entry_id' and user_id=auth.uid();
delete from public.personal_financial_entries
where id=:'personal_audit_entry_id' and user_id=auth.uid();
select 1 / case when (
  select count(*)=3
    and count(*) filter (where event_type='created' and before_data is null and after_data->>'amount_minor'='1250')=1
    and count(*) filter (where event_type='updated' and before_data->>'amount_minor'='1250' and after_data->>'amount_minor'='1500')=1
    and count(*) filter (where event_type='deleted' and before_data->>'amount_minor'='1500' and after_data is null)=1
  from public.personal_financial_entry_events
  where entry_id=:'personal_audit_entry_id' and user_id=auth.uid()
) then 1 else 0 end;
do $test$
begin
  if has_table_privilege('authenticated','public.personal_financial_entry_events','INSERT')
    or has_table_privilege('authenticated','public.personal_financial_entry_events','UPDATE')
    or has_table_privilege('authenticated','public.personal_financial_entry_events','DELETE') then
    raise exception 'Authenticated users can mutate personal finance audit events';
  end if;
end;
$test$;
reset role;


-- SYSCOHADA double-entry journal: balanced posting, trial balance, idempotency and reversal.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.install_syscohada_chart(:'org_a') as installed_syscohada_accounts \gset
select 1 / case when :'installed_syscohada_accounts'::integer >= 60 then 1 else 0 end;
select id as cash_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_code='57' \gset
select id as revenue_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_code='70' \gset
select public.post_accounting_journal(
  :'org_a',current_date,'XOF','Vente comptant de test',
  jsonb_build_array(
    jsonb_build_object('account_id',:'cash_gl_account','side','debit','amount_minor',10000,'memo','Encaissement'),
    jsonb_build_object('account_id',:'revenue_gl_account','side','credit','amount_minor',10000,'memo','Vente')
  ),
  'syscohada-test-sale-0001','integration_test',null
) as test_gl_journal_id \gset
select 1 / case when exists(
  select 1 from public.accounting_journals
  where id=:'test_gl_journal_id' and organization_id=:'org_a'
    and status='posted' and posted_by=auth.uid()
) then 1 else 0 end;
select 1 / case when (
  select debit_total_minor=10000 and credit_total_minor=0 and net_balance_minor=10000
  from public.accounting_trial_balance
  where organization_id=:'org_a' and account_id=:'cash_gl_account'
) then 1 else 0 end;
select 1 / case when (
  select count(*)=2 from public.accounting_general_ledger
  where organization_id=:'org_a' and journal_id=:'test_gl_journal_id'
) then 1 else 0 end;

select set_config('pactora.test.gl_cash',:'cash_gl_account',false);
select set_config('pactora.test.gl_revenue',:'revenue_gl_account',false);

-- A replay with the same idempotency key returns the original journal.
select public.post_accounting_journal(
  :'org_a',current_date,'XOF','Vente comptant de test',
  jsonb_build_array(
    jsonb_build_object('account_id',:'cash_gl_account','side','debit','amount_minor',10000,'memo','Encaissement'),
    jsonb_build_object('account_id',:'revenue_gl_account','side','credit','amount_minor',10000,'memo','Vente')
  ),
  'syscohada-test-sale-0001','integration_test',null
) as replayed_gl_journal_id \gset
select 1 / case when :'replayed_gl_journal_id'::uuid=:'test_gl_journal_id'::uuid then 1 else 0 end;

-- Reusing an idempotency key with different accounting data is rejected.
do $test$
begin
  begin
    perform public.post_accounting_journal(
      current_setting('pactora.test.org_a')::uuid,current_date,'XOF','Payload différent',
      jsonb_build_array(
        jsonb_build_object('account_id',current_setting('pactora.test.gl_cash')::uuid,'side','debit','amount_minor',10000,'memo','Encaissement'),
        jsonb_build_object('account_id',current_setting('pactora.test.gl_revenue')::uuid,'side','credit','amount_minor',10000,'memo','Vente')
      ),'syscohada-test-sale-0001','integration_test',null
    );
    raise exception 'A different payload reused an idempotency key';
  exception when unique_violation then null;
  end;
end;
$test$;

-- Invoice posting waits for explicit account mapping, then creates the receivable/revenue/tax journal.
select public.create_sales_document_with_lines(
  :'org_a',null,'AUTO-GL-'||substr(gen_random_uuid()::text,1,8),'invoice','XOF',
  current_date,current_date+30,'Facture comptabilisation automatique',
  jsonb_build_array(jsonb_build_object(
    'description','Prestation de test','quantity',1,'unit_price_minor',25000,'tax_rate',18
  ))
) as auto_gl_invoice_id \gset
update public.sales_documents set status='sent'
where id=:'auto_gl_invoice_id' and organization_id=:'org_a';
select 1 / case when exists(
  select 1 from public.accounting_source_postings
  where organization_id=:'org_a' and source_type='sales_invoice'
    and source_id=:'auto_gl_invoice_id'::uuid and status='pending_configuration'
) then 1 else 0 end;
select id as receivable_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_code='41' \gset
select id as tax_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_code='44' \gset
select id as mobile_money_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_code='55' \gset
select public.set_accounting_account_mapping(:'org_a','customer_receivable',:'receivable_gl_account');
select public.set_accounting_account_mapping(:'org_a','sales_revenue',:'revenue_gl_account');
select public.set_accounting_account_mapping(:'org_a','output_tax',:'tax_gl_account');
select public.set_accounting_account_mapping(:'org_a','mobile_money',:'mobile_money_gl_account');
select public.process_pending_accounting_postings(:'org_a',100) as processed_accounting_sources \gset
select 1 / case when :'processed_accounting_sources'::integer>=1 then 1 else 0 end;
select 1 / case when exists(
  select 1 from public.accounting_source_postings p
  join public.accounting_journals j on j.id=p.journal_id
  where p.organization_id=:'org_a' and p.source_type='sales_invoice'
    and p.source_id=:'auto_gl_invoice_id'::uuid and p.status='posted'
    and j.status='posted' and j.currency='XOF'
    and (select sum(amount_minor) from public.accounting_journal_lines
      where journal_id=j.id and side='debit')=29500
    and (select sum(amount_minor) from public.accounting_journal_lines
      where journal_id=j.id and side='credit')=29500
    and (select count(*) from public.accounting_journal_lines where journal_id=j.id)=3
) then 1 else 0 end;

-- Mobile-money receipt debits the e-money account and credits the customer receivable.
insert into public.sales_payments(
  organization_id,sales_document_id,amount_minor,currency,payment_date,method,recorded_by
) values(
  :'org_a',:'auto_gl_invoice_id',10000,'XOF',current_date,'mobile_money',auth.uid()
) returning id as auto_gl_payment_id \gset
select 1 / case when exists(
  select 1 from public.accounting_source_postings p
  join public.accounting_journals j on j.id=p.journal_id
  where p.organization_id=:'org_a' and p.source_type='sales_payment'
    and p.source_id=:'auto_gl_payment_id'::uuid and p.status='posted'
    and j.status='posted'
    and exists(select 1 from public.accounting_journal_lines l
      where l.journal_id=j.id and l.account_id=:'mobile_money_gl_account'::uuid
        and l.side='debit' and l.amount_minor=10000)
    and exists(select 1 from public.accounting_journal_lines l
      where l.journal_id=j.id and l.account_id=:'receivable_gl_account'::uuid
        and l.side='credit' and l.amount_minor=10000)
) then 1 else 0 end;

-- Unbalanced journals are rejected atomically.
select set_config('pactora.test.gl_cash',:'cash_gl_account',false);
select set_config('pactora.test.gl_revenue',:'revenue_gl_account',false);
do $test$
begin
  begin
    perform public.post_accounting_journal(
      current_setting('pactora.test.org_a')::uuid,current_date,'XOF','Écriture déséquilibrée',
      jsonb_build_array(
        jsonb_build_object('account_id',current_setting('pactora.test.gl_cash')::uuid,'side','debit','amount_minor',10000),
        jsonb_build_object('account_id',current_setting('pactora.test.gl_revenue')::uuid,'side','credit','amount_minor',9000)
      ),'syscohada-unbalanced-0001',null,null
    );
    raise exception 'Unbalanced journal was accepted';
  exception when check_violation then null;
  end;
end;
$test$;

select public.reverse_accounting_journal(:'org_a',:'test_gl_journal_id',current_date,'Correction du test') as test_gl_reversal_id \gset
select 1 / case when exists(
  select 1 from public.accounting_journals
  where id=:'test_gl_journal_id' and status='reversed'
) and exists(
  select 1 from public.accounting_journals
  where id=:'test_gl_reversal_id' and reversal_of=:'test_gl_journal_id'::uuid and status='posted'
) then 1 else 0 end;
select 1 / case when (
  select debit_total_minor=10000 and credit_total_minor=10000
  from public.accounting_trial_balance
  where organization_id=:'org_a' and account_id=:'cash_gl_account'
) then 1 else 0 end;

-- A non-manager member cannot post journals.
select public.update_org_member(:'org_a','20000000-0000-4000-8000-000000000002','member','active');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);
do $test$
begin
  begin
    perform public.post_accounting_journal(
      current_setting('pactora.test.org_a')::uuid,current_date,'XOF','Unauthorized journal',
      '[]'::jsonb,'syscohada-denied-0001',null,null
    );
    raise exception 'Non-manager unexpectedly posted a journal';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;


-- Offline sales drafts: owner-scoped cloud backup, revision conflict protection and no direct writes.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.sync_offline_sales_draft(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, :'org_a',
  'invoice','Offline test draft',
  '{"documentType":"invoice","lines":[],"currency":"XOF"}'::jsonb,0
) as offline_draft_revision \gset
select 1 / case when :'offline_draft_revision'::integer=1 then 1 else 0 end;
select public.sync_offline_sales_draft(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, :'org_a',
  'invoice','Offline test draft updated',
  '{"documentType":"invoice","lines":[{"description":"Updated"}],"currency":"XOF"}'::jsonb,1
) as offline_draft_revision_2 \gset
select 1 / case when :'offline_draft_revision_2'::integer=2 then 1 else 0 end;
do $test$
begin
  begin
    perform public.sync_offline_sales_draft(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      current_setting('pactora.test.org_a')::uuid,
      'invoice','Stale draft','{"lines":[]}'::jsonb,1
    );
    raise exception 'A stale offline draft revision was accepted';
  exception when serialization_failure then null;
  end;
  begin
    insert into public.offline_sales_drafts(
      id,organization_id,user_id,draft_type,title,payload
    ) values (
      gen_random_uuid(),current_setting('pactora.test.org_a')::uuid,auth.uid(),
      'invoice','Direct insert','{"lines":[]}'::jsonb
    );
    raise exception 'A direct offline draft insert was accepted';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select 1 / case when exists(
  select 1 from public.offline_sales_drafts
  where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
    and organization_id=:'org_a' and user_id=auth.uid() and revision=2
) then 1 else 0 end;
reset role;

-- An outsider cannot read another user's cloud draft or sync into an organization.
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when not exists(
  select 1 from public.offline_sales_drafts
  where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
) then 1 else 0 end;
do $test$
begin
  begin
    perform public.sync_offline_sales_draft(
      gen_random_uuid(),current_setting('pactora.test.org_a')::uuid,
      'invoice','Unauthorized draft','{"lines":[]}'::jsonb,0
    );
    raise exception 'A user outside the organization synced an offline draft';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;


-- Cloud draft deletion is owner-scoped; a non-member cannot remove another user's copy.
do $test$
begin
  begin
    perform public.delete_offline_sales_draft(
      'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid,
      current_setting('pactora.test.org_a')::uuid
    );
    raise exception 'An outsider deleted another user cloud draft';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.delete_offline_sales_draft(
  'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid, :'org_a'
) as deleted_offline_draft \gset
select 1 / case when :'deleted_offline_draft'::boolean then 1 else 0 end;
select 1 / case when not exists(
  select 1 from public.offline_sales_drafts
  where id='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'::uuid
) then 1 else 0 end;
reset role;


-- Commercial vouchers: secure code storage, preview, partial value redemption,
-- idempotent retries, coupon usage limits and role boundaries.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

select public.create_commercial_voucher(
  :'org_a','gift_voucher','PACTORA-GIFT-0001','XOF','stored_value',
  10000,null,0,current_date,current_date+30,null,
  'Voucher test recipient',null,'Integration voucher'
) as test_gift_voucher_id \gset

select 1 / case when exists(
  select 1 from public.commercial_vouchers_safe
  where id=:'test_gift_voucher_id' and organization_id=:'org_a'
    and kind='gift_voucher' and balance_minor=10000 and status='active'
) then 1 else 0 end;
select 1 / case when exists(
  select 1 from public.audit_logs a
  join public.commercial_vouchers_safe v on v.id=a.entity_id and v.organization_id=a.organization_id
  where a.organization_id=:'org_a' and a.action='commercial_voucher.created'
    and a.entity_id=:'test_gift_voucher_id'
    and a.metadata->>'voucher_number'=v.voucher_number
    and a.metadata->>'code_hint'='0001'
) then 1 else 0 end;
select 1 / case when not has_table_privilege('authenticated','public.commercial_vouchers','SELECT')
  then 1 else 0 end;
select 1 / case when
  has_column_privilege('authenticated','public.commercial_vouchers','id','SELECT')
  and not has_column_privilege('authenticated','public.commercial_vouchers','code_hash','SELECT')
  and not has_column_privilege('anon','public.commercial_vouchers','id','SELECT')
  then 1 else 0 end;

select 1 / case when (public.quote_commercial_voucher(
  :'org_a','PACTORA-GIFT-0001','XOF',4000
)->>'discount_minor')::bigint=4000 then 1 else 0 end;

select public.redeem_commercial_voucher(
  :'org_a','PACTORA-GIFT-0001','XOF',4000,'POS-TEST-GIFT-0001'
) as test_gift_redemption \gset
select 1 / case when (:'test_gift_redemption'::jsonb->>'discount_minor')::bigint=4000
  and (:'test_gift_redemption'::jsonb->>'remaining_balance_minor')::bigint=6000
  and (:'test_gift_redemption'::jsonb->>'idempotent')::boolean=false
  then 1 else 0 end;

select public.redeem_commercial_voucher(
  :'org_a','PACTORA-GIFT-0001','XOF',4000,'POS-TEST-GIFT-0001'
) as test_gift_redemption_retry \gset
select 1 / case when (:'test_gift_redemption_retry'::jsonb->>'idempotent')::boolean=true
  and (:'test_gift_redemption_retry'::jsonb->>'discount_minor')::bigint=4000
  then 1 else 0 end;
select 1 / case when (select count(*)=1 from public.commercial_voucher_redemptions
  where voucher_id=:'test_gift_voucher_id') then 1 else 0 end;

select public.redeem_commercial_voucher(
  :'org_a','PACTORA-GIFT-0001','XOF',7000,'POS-TEST-GIFT-0002'
) as test_gift_final_redemption \gset
select 1 / case when (:'test_gift_final_redemption'::jsonb->>'discount_minor')::bigint=6000
  and (:'test_gift_final_redemption'::jsonb->>'remaining_balance_minor')::bigint=0
  then 1 else 0 end;
select 1 / case when exists(
  select 1 from public.commercial_vouchers_safe
  where id=:'test_gift_voucher_id' and status='exhausted'
    and balance_minor=0 and redemption_count=2
) then 1 else 0 end;

select public.create_commercial_voucher(
  :'org_a','discount_coupon','PACTORA-COUPON-0001','XOF','percent',
  0,1500,5000,current_date,current_date+30,1,
  null,null,'Coupon integration test'
) as test_discount_coupon_id \gset
select 1 / case when (public.quote_commercial_voucher(
  :'org_a','PACTORA-COUPON-0001','XOF',20000
)->>'discount_minor')::bigint=3000 then 1 else 0 end;
select public.redeem_commercial_voucher(
  :'org_a','PACTORA-COUPON-0001','XOF',20000,'POS-TEST-COUPON-0001'
) as test_coupon_redemption \gset
select 1 / case when (:'test_coupon_redemption'::jsonb->>'discount_minor')::bigint=3000
  and exists(select 1 from public.commercial_vouchers_safe
    where id=:'test_discount_coupon_id' and status='exhausted' and redemption_count=1)
  then 1 else 0 end;

select public.create_commercial_voucher(
  :'org_a','gift_voucher','PACTORA-MEMBER-0001','XOF','stored_value',
  5000,null,0,current_date,current_date+30,null,null,null,null
) as test_member_gift_voucher_id \gset

-- An active member can redeem but cannot issue vouchers.
select public.update_org_member(:'org_a','20000000-0000-4000-8000-000000000002','member','active');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);
do $test$
begin
  begin
    perform public.create_commercial_voucher(
      current_setting('pactora.test.org_a')::uuid,'gift_voucher','PACTORA-GIFT-0002','XOF',
      'stored_value',5000,null,0,current_date,current_date+10,null,null,null,null
    );
    raise exception 'A non-manager unexpectedly issued a voucher';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select public.redeem_commercial_voucher(
  :'org_a','PACTORA-MEMBER-0001','XOF',1000,'POS-TEST-GIFT-MEMBER-0001'
) as test_member_redemption \gset
select 1 / case when (:'test_member_redemption'::jsonb->>'discount_minor')::bigint=1000
  then 1 else 0 end;
reset role;


-- Personal vault is isolated from organization membership and other authenticated users.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

insert into public.personal_documents(owner_user_id,title,category,expires_on)
values (auth.uid(),'Personal identity record','identity',current_date + 90)
returning id as personal_document_id \gset
select gen_random_uuid() as personal_version_id \gset
select set_config('pactora.test.personal_document_id', :'personal_document_id', false);
select set_config('pactora.test.personal_version_id', :'personal_version_id', false);

insert into storage.objects(bucket_id,name)
values (
  'pactora-personal-documents',
  auth.uid()::text || '/' || :'personal_document_id' || '/' || :'personal_version_id' || '/identity.pdf'
);
-- A personal upload is not readable until its immutable version is registered.
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-personal-documents'
  and name = auth.uid()::text || '/' || :'personal_document_id' || '/' || :'personal_version_id' || '/identity.pdf';

-- Authenticated clients cannot forge immutable version metadata or invoke the registration RPC.
do $test$
begin
  begin
    insert into public.personal_document_versions(
      id,document_id,owner_user_id,version_number,storage_path,original_filename,mime_type,byte_size,checksum_sha256
    ) values (
      current_setting('pactora.test.personal_version_id')::uuid,
      current_setting('pactora.test.personal_document_id')::uuid,
      auth.uid(), 1,
      auth.uid()::text || '/' || current_setting('pactora.test.personal_document_id') || '/' ||
        current_setting('pactora.test.personal_version_id') || '/identity.pdf',
      'identity.pdf','application/pdf',1024,repeat('a',64)
    );
    raise exception 'An authenticated client forged an immutable personal version';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.register_personal_document_version(
      auth.uid(),
      current_setting('pactora.test.personal_document_id')::uuid,
      current_setting('pactora.test.personal_version_id')::uuid,
      auth.uid()::text || '/' || current_setting('pactora.test.personal_document_id') || '/' ||
        current_setting('pactora.test.personal_version_id') || '/identity.pdf',
      'identity.pdf','application/pdf',1024,repeat('a',64)
    );
    raise exception 'An authenticated client invoked the server-only registration RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Trusted server registration allocates the first immutable version.
reset role;
set role service_role;
select public.register_personal_document_version(
  '10000000-0000-4000-8000-000000000001',
  :'personal_document_id'::uuid,
  :'personal_version_id'::uuid,
  '10000000-0000-4000-8000-000000000001/' || :'personal_document_id' || '/' || :'personal_version_id' || '/identity.pdf',
  'identity.pdf','application/pdf',1024,repeat('a',64)
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

-- The second version registration receives the next sequential version number.
-- The RPC returns 2 only when it allocates the next immutable version.
-- The second version is also registered through the trusted server boundary.
select gen_random_uuid() as personal_version_two_id \gset
select set_config('pactora.test.personal_version_two_id', :'personal_version_two_id', false);
insert into storage.objects(bucket_id,name)
values (
  'pactora-personal-documents',
  auth.uid()::text || '/' || :'personal_document_id' || '/' || :'personal_version_two_id' || '/identity-v2.pdf'
);
reset role;
set role service_role;
select 1 / case when public.register_personal_document_version(
  '10000000-0000-4000-8000-000000000001',
  :'personal_document_id'::uuid,
  :'personal_version_two_id'::uuid,
  '10000000-0000-4000-8000-000000000001/' || :'personal_document_id' || '/' || :'personal_version_two_id' || '/identity-v2.pdf',
  'identity-v2.pdf','application/pdf',2048,repeat('b',64)
) = 2 then 1 else 0 end;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select 1 / case when count(*) = 2 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-personal-documents'
  and name like auth.uid()::text || '/' || :'personal_document_id' || '/%';

-- The owner can archive and restore without losing the version or event history.
update public.personal_documents set status='archived',archived_at=now()
where id = :'personal_document_id';
-- Archiving hides the record from active listings but preserves owner access to retained files.
select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-personal-documents'
  and name = auth.uid()::text || '/' || :'personal_document_id' || '/' || :'personal_version_id' || '/identity.pdf';
select 1 / case when count(*) = 1 and min(event_type) = 'document.archived' then 1 else 0 end
from public.personal_document_events
where document_id = :'personal_document_id' and event_type = 'document.archived';
update public.personal_documents set status='active',archived_at=null
where id = :'personal_document_id';
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_events
where document_id = :'personal_document_id' and event_type = 'document.restored';

-- A member of the same organization still cannot see the owner's personal vault.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.personal_documents where id = current_setting('pactora.test.personal_document_id')::uuid;
select 1 / case when count(*) = 0 then 1 else 0 end
from public.personal_document_versions where document_id = current_setting('pactora.test.personal_document_id')::uuid;
select 1 / case when count(*) = 0 then 1 else 0 end
from public.personal_document_events where document_id = current_setting('pactora.test.personal_document_id')::uuid;
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects where bucket_id='pactora-personal-documents'
  and name like '10000000-0000-4000-8000-000000000001/' || current_setting('pactora.test.personal_document_id') || '/%';

do $test$
begin
  begin
    insert into public.personal_documents(owner_user_id,title,category)
    values ('10000000-0000-4000-8000-000000000001','Impersonated personal record','identity');
    raise exception 'A member impersonated another personal vault owner';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A fully unrelated account is also denied.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.personal_documents where id = current_setting('pactora.test.personal_document_id')::uuid;
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects where bucket_id='pactora-personal-documents'
  and name like '10000000-0000-4000-8000-000000000001/' || current_setting('pactora.test.personal_document_id') || '/%';

-- Restore the owner context and confirm immutable file versions cannot be changed/deleted.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    update public.personal_document_versions
    set checksum_sha256=repeat('b',64)
    where id=current_setting('pactora.test.personal_version_id')::uuid;
    raise exception 'A personal document version checksum was mutable';
  exception when insufficient_privilege then null;
  end;
  begin
    delete from public.personal_document_versions
    where id=current_setting('pactora.test.personal_version_id')::uuid;
    raise exception 'A personal document version was deletable';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;


-- Personal document expiry reminders are private, idempotent and superseded when expiry changes.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
update public.personal_documents
set expires_on = current_date + 7
where id = current_setting('pactora.test.personal_document_id')::uuid;

insert into public.personal_documents(owner_user_id,title,category,expires_on)
values (auth.uid(),'Reminder supersede test','identity',current_date + 30)
returning id as personal_reminder_supersede_document_id \gset
select set_config('pactora.test.personal_reminder_supersede_document_id', :'personal_reminder_supersede_document_id', false);

reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.process_personal_document_expiry_reminders(current_date);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_document_id')::uuid
  and checkpoint = 'expires_7d' and superseded_at is null;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_reminder_supersede_document_id')::uuid
  and checkpoint = 'expires_30d' and superseded_at is null;

-- Re-running the scheduler cannot create duplicate reminders for the same expiry checkpoint.
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.process_personal_document_expiry_reminders(current_date);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_document_id')::uuid
  and checkpoint = 'expires_7d';

-- An expiry edit supersedes the old pending reminder without deleting its history.
update public.personal_documents
set expires_on = current_date + 60
where id = current_setting('pactora.test.personal_reminder_supersede_document_id')::uuid;
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.process_personal_document_expiry_reminders(current_date);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_reminder_supersede_document_id')::uuid
  and checkpoint = 'expires_30d' and superseded_at is not null;

-- Restoring the previous expiry date reactivates the existing reminder without duplicating it.
update public.personal_documents
set expires_on = current_date + 30
where id = current_setting('pactora.test.personal_reminder_supersede_document_id')::uuid;
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.process_personal_document_expiry_reminders(current_date);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_reminder_supersede_document_id')::uuid
  and checkpoint = 'expires_30d' and superseded_at is null;

-- Only the owner can acknowledge a personal expiry reminder.
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_document_id')::uuid
  and checkpoint = 'expires_7d' and superseded_at is null;
select public.mark_personal_document_reminder_read((
  select id from public.personal_document_reminders
  where document_id = current_setting('pactora.test.personal_document_id')::uuid
    and checkpoint = 'expires_7d'
));
select 1 / case when count(*) = 1 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_document_id')::uuid
  and checkpoint = 'expires_7d' and read_at is not null;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.personal_document_reminders
where document_id = current_setting('pactora.test.personal_document_id')::uuid;
reset role;


-- Personal document shares are bearer-token capabilities: hashed, bounded and revocable.
reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
insert into public.personal_document_shares(
  owner_user_id, document_id, version_id, token_hash, permission, expires_at, max_access_count
) values (
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.personal_document_id')::uuid,
  current_setting('pactora.test.personal_version_id')::uuid,
  repeat('c',64), 'view', now() + interval '1 day', 2
);
-- Public landing-page metadata lookup is read-only and does not consume an access.
select 1 / case when public.inspect_personal_document_share(repeat('c',64))->>'permission' = 'view'
  then 1 else 0 end;
select 1 / case when (
  select access_count = 0 from public.personal_document_shares
  where token_hash = repeat('c',64)
) then 1 else 0 end;

-- A forbidden download attempt is denied without consuming a view-only access.
select 1 / case when public.resolve_personal_document_share(repeat('c',64), true) is null
  then 1 else 0 end;
select 1 / case when (
  select access_count = 0 from public.personal_document_shares
  where token_hash = repeat('c',64)
) then 1 else 0 end;

select 1 / case when
  public.resolve_personal_document_share(repeat('c',64))->>'original_filename' = 'identity.pdf'
  then 1 else 0 end;
select 1 / case when (
  select access_count = 1 from public.personal_document_shares
  where token_hash = repeat('c',64)
) then 1 else 0 end;

-- Successful view and download resolutions append owner-scoped immutable events.
select 1 / case when (
  select count(*) = 1 from public.personal_document_share_events
  where share_id = (select id from public.personal_document_shares where token_hash = repeat('c',64))
    and event_type = 'viewed'
) then 1 else 0 end;

-- The resolver enforces the access cap atomically and refuses further resolutions.
select public.resolve_personal_document_share(repeat('c',64));
select 1 / case when public.resolve_personal_document_share(repeat('c',64)) is null
  then 1 else 0 end;

-- A revoked token is no longer resolvable, even if its expiry is still in the future.
update public.personal_document_shares
set revoked_at = now()
where token_hash = repeat('c',64);
insert into public.personal_document_share_events(share_id, owner_user_id, document_id, event_type)
select id, owner_user_id, document_id, 'revoked'
from public.personal_document_shares where token_hash = repeat('c',64);
select 1 / case when (
  select count(*) = 3 from public.personal_document_share_events
  where share_id = (select id from public.personal_document_shares where token_hash = repeat('c',64))
) then 1 else 0 end;
reset role;
do $test$
begin
  begin
    update public.personal_document_share_events
    set metadata = '{"tampered":true}'::jsonb
    where share_id = (select id from public.personal_document_shares where token_hash = repeat('c',64));
    raise exception 'A share audit event was mutable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select 1 / case when public.resolve_personal_document_share(repeat('c',64)) is null
  then 1 else 0 end;

-- Authenticated users cannot inspect the share ledger or invoke the privileged resolver.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when (
  select count(*) = 3 from public.personal_document_share_events
  where document_id = current_setting('pactora.test.personal_document_id')::uuid
) then 1 else 0 end;
do $test$
begin
  begin
    perform count(*) from public.personal_document_shares;
    raise exception 'An authenticated user read the private share ledger';
  exception when insufficient_privilege then null;
  end;
  begin
    perform public.resolve_personal_document_share(repeat('c',64));
    raise exception 'An authenticated user invoked the privileged share resolver';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '30000000-0000-4000-8000-000000000003', false);
select set_config('request.jwt.claims', '{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}', false);
select 1 / case when (
  select count(*) = 0 from public.personal_document_share_events
  where document_id = current_setting('pactora.test.personal_document_id')::uuid
) then 1 else 0 end;
reset role;


-- Permanent personal document deletion is privileged, retry-safe, and keeps a minimal evidence tombstone.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
insert into public.personal_documents(owner_user_id,title,category)
values (auth.uid(),'Retention test identity','identity')
returning id as retention_document_id \gset
select gen_random_uuid() as retention_version_id \gset
select set_config('pactora.test.retention_document_id', :'retention_document_id', false);
select set_config('pactora.test.retention_version_id', :'retention_version_id', false);

-- Browser users cannot bypass the deletion orchestrator by changing lifecycle state directly.
do $test$
begin
  begin
    update public.personal_documents set status = 'deletion_pending'
    where id = current_setting('pactora.test.retention_document_id')::uuid;
    raise exception 'An authenticated owner bypassed deletion preparation';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

reset role;
-- Keep the database owner for Storage fixture writes while presenting the trusted service JWT to SECURITY DEFINER RPCs.
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"role":"service_role","sub":"10000000-0000-4000-8000-000000000001"}', false);
insert into storage.objects(bucket_id,name)
values (
  'pactora-personal-documents',
  '10000000-0000-4000-8000-000000000001/' || current_setting('pactora.test.retention_document_id') || '/' ||
  current_setting('pactora.test.retention_version_id') || '/retention.pdf'
);
select public.register_personal_document_version(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.retention_document_id')::uuid,
  current_setting('pactora.test.retention_version_id')::uuid,
  '10000000-0000-4000-8000-000000000001/' || current_setting('pactora.test.retention_document_id') || '/' ||
    current_setting('pactora.test.retention_version_id') || '/retention.pdf',
  'retention.pdf','application/pdf',1024,repeat('d',64)
);
-- Simulate an uploaded orphan whose version registration did not complete.
select gen_random_uuid() as retention_orphan_id \gset
insert into storage.objects(bucket_id,name)
values (
  'pactora-personal-documents',
  '10000000-0000-4000-8000-000000000001/' || current_setting('pactora.test.retention_document_id') || '/' ||
  :'retention_orphan_id' || '/orphan.tmp'
);

insert into public.personal_document_shares(
  owner_user_id,document_id,version_id,token_hash,permission,expires_at
) values (
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.retention_document_id')::uuid,
  current_setting('pactora.test.retention_version_id')::uuid,
  repeat('e',64),'view',now() + interval '1 day'
);

-- Enter the recycle-bin lifecycle before simulating an expired recovery deadline.
select public.trash_personal_document(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.retention_document_id')::uuid
);
update public.personal_documents
set trashed_at = now() - interval '31 days',
    purge_after = now() - interval '1 day'
where id = current_setting('pactora.test.retention_document_id')::uuid;

select 1 / case when jsonb_array_length(public.prepare_personal_document_deletion(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.retention_document_id')::uuid
) -> 'storage_paths') = 2 then 1 else 0 end;
select 1 / case when count(*) = 1 and bool_and(revoked_at is not null)
  then 1 else 0 end
from public.personal_document_shares
where document_id = current_setting('pactora.test.retention_document_id')::uuid;
select 1 / case when count(*) = 1 and bool_and(event_type = 'revoked')
  then 1 else 0 end
from public.personal_document_share_events
where document_id = current_setting('pactora.test.retention_document_id')::uuid;
select 1 / case when count(*) = 1 and bool_and(status = 'deletion_pending')
  then 1 else 0 end
from public.personal_documents
where id = current_setting('pactora.test.retention_document_id')::uuid;

-- Finalization must fail closed until every private Storage object is gone.
do $test$
begin
  begin
    perform public.complete_personal_document_deletion(
      '10000000-0000-4000-8000-000000000001',
      current_setting('pactora.test.retention_document_id')::uuid
    );
    raise exception 'Deletion finalized while a Storage object remained';
  exception when object_not_in_prerequisite_state then
    null;
  end;
end;
$test$;

delete from storage.objects
where bucket_id = 'pactora-personal-documents'
  and name like '10000000-0000-4000-8000-000000000001/' ||
    current_setting('pactora.test.retention_document_id') || '/%';
select public.complete_personal_document_deletion(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.retention_document_id')::uuid
);
-- Repeating completion is safe and leaves the tombstone unchanged.
select public.complete_personal_document_deletion(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.retention_document_id')::uuid
);
select 1 / case when count(*) = 1 and bool_and(status = 'deleted')
  and bool_and(title = 'Document supprimé') and bool_and(deleted_at is not null)
  then 1 else 0 end
from public.personal_documents
where id = current_setting('pactora.test.retention_document_id')::uuid;
select 1 / case when count(*) = 1 and bool_and(checksum_sha256 = repeat('d',64))
  then 1 else 0 end
from public.personal_document_versions
where document_id = current_setting('pactora.test.retention_document_id')::uuid;
select 1 / case when count(*) = 1 and bool_and(event_type = 'document.deleted')
  then 1 else 0 end
from public.personal_document_events
where document_id = current_setting('pactora.test.retention_document_id')::uuid
  and event_type = 'document.deleted';
select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-personal-documents'
  and name like '10000000-0000-4000-8000-000000000001/' ||
    current_setting('pactora.test.retention_document_id') || '/%';

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    update public.personal_documents set status = 'active'
    where id = current_setting('pactora.test.retention_document_id')::uuid;
    raise exception 'A deleted personal document was restored';
  exception when object_not_in_prerequisite_state then
    null;
  end;
end;
$test$;

-- Deletion orchestration is not executable by browser roles.
select 1 / case when not has_function_privilege(
  'authenticated','public.prepare_personal_document_deletion(uuid,uuid)','EXECUTE'
) and not has_function_privilege(
  'authenticated','public.complete_personal_document_deletion(uuid,uuid)','EXECUTE'
) then 1 else 0 end;
-- Contract sentinels consumed by scripts/check-migrations.mjs.
-- Personal document deletion is not exposed to authenticated clients.
-- Deletion preparation revokes every active share.
-- Deletion cannot finalize while storage objects remain.
-- Deletion retains immutable version fingerprints.
-- A deleted personal document cannot be restored.


-- Integrity results are written by trusted server code and readable only by their owner.
reset role;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"role":"service_role","sub":"10000000-0000-4000-8000-000000000001"}', false);
insert into public.personal_document_integrity_checks(
  owner_user_id,document_id,version_id,result,
  expected_checksum_sha256,actual_checksum_sha256,
  expected_byte_size,actual_byte_size
) values (
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.retention_document_id')::uuid,
  current_setting('pactora.test.retention_version_id')::uuid,
  'verified',repeat('d',64),repeat('d',64),1024,1024
);

do $test$
begin
  begin
    insert into public.personal_document_integrity_checks(
      owner_user_id,document_id,version_id,result,
      expected_checksum_sha256,actual_checksum_sha256,
      expected_byte_size,actual_byte_size
    ) values (
      '10000000-0000-4000-8000-000000000001',
      current_setting('pactora.test.retention_document_id')::uuid,
      current_setting('pactora.test.retention_version_id')::uuid,
      'verified',repeat('d',64),repeat('d',64),1024,1024
    );
    raise exception 'Integrity cooldown did not block a repeated verification';
  exception when lock_not_available then
    null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 1 and bool_and(result = 'verified')
  then 1 else 0 end
from public.personal_document_integrity_checks
where document_id = current_setting('pactora.test.retention_document_id')::uuid;

-- Authenticated clients cannot write, update, or delete verification history.
select 1 / case when
  not has_table_privilege('authenticated','public.personal_document_integrity_checks','INSERT')
  and not has_table_privilege('authenticated','public.personal_document_integrity_checks','UPDATE')
  and not has_table_privilege('authenticated','public.personal_document_integrity_checks','DELETE')
  and has_table_privilege('service_role','public.personal_document_integrity_checks','INSERT')
  and not has_table_privilege('service_role','public.personal_document_integrity_checks','UPDATE')
  and not has_table_privilege('service_role','public.personal_document_integrity_checks','DELETE')
  then 1 else 0 end;

do $test$
begin
  begin
    update public.personal_document_integrity_checks
      set result = 'checksum_mismatch'
      where document_id = current_setting('pactora.test.retention_document_id')::uuid;
    raise exception 'Authenticated user modified immutable integrity history';
  exception when insufficient_privilege then
    null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"outsider@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.personal_document_integrity_checks
where document_id = current_setting('pactora.test.retention_document_id')::uuid;

-- Contract sentinels consumed by scripts/check-migrations.mjs.
-- Personal document integrity ledger is owner-readable only.
-- Personal document integrity history is immutable to authenticated users.
-- Personal document integrity writes are restricted to trusted server code.\n-- Repeated integrity checks are throttled per version.
reset role;

-- Personal vault recycle bin: owner can restore within 30 days; purge is impossible before expiry.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
insert into public.personal_documents(owner_user_id,title,category)
values (auth.uid(),'Recycle bin lifecycle test','identity')
returning id as recycle_document_id \gset
select set_config('pactora.test.recycle_document_id', :'recycle_document_id', false);

do $test$
begin
  begin
    update public.personal_documents set status='trashed'
    where id=current_setting('pactora.test.recycle_document_id')::uuid;
    raise exception 'Authenticated owner bypassed the trash RPC';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"role":"service_role","sub":"10000000-0000-4000-8000-000000000001"}',false);
select gen_random_uuid() as recycle_version_id \gset
select set_config('pactora.test.recycle_version_id', :'recycle_version_id', false);
insert into storage.objects(bucket_id,name)
values ('pactora-personal-documents',
  '10000000-0000-4000-8000-000000000001/' ||
  current_setting('pactora.test.recycle_document_id') || '/' ||
  current_setting('pactora.test.recycle_version_id') || '/recycle.pdf');
select public.register_personal_document_version(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.recycle_document_id')::uuid,
  current_setting('pactora.test.recycle_version_id')::uuid,
  '10000000-0000-4000-8000-000000000001/' ||
    current_setting('pactora.test.recycle_document_id') || '/' ||
    current_setting('pactora.test.recycle_version_id') || '/recycle.pdf',
  'recycle.pdf','application/pdf',1024,repeat('f',64)
);
insert into public.personal_document_shares(
  owner_user_id,document_id,version_id,token_hash,permission,expires_at
) values (
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.recycle_document_id')::uuid,
  current_setting('pactora.test.recycle_version_id')::uuid,
  repeat('a',64),'view',now()+interval '1 day'
);
select public.trash_personal_document(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.recycle_document_id')::uuid
);
select 1 / case when count(*)=1 and bool_and(status='trashed')
  and bool_and(status_before_trash='active')
  and bool_and(purge_after > now() + interval '29 days')
  then 1 else 0 end
from public.personal_documents
where id=current_setting('pactora.test.recycle_document_id')::uuid;
select 1 / case when count(*)=1 and bool_and(revoked_at is not null)
  then 1 else 0 end
from public.personal_document_shares
where document_id=current_setting('pactora.test.recycle_document_id')::uuid;
select 1 / case when count(*)=1 and bool_and(event_type='revoked')
  then 1 else 0 end
from public.personal_document_share_events
where document_id=current_setting('pactora.test.recycle_document_id')::uuid;
select 1 / case when count(*)=1
  then 1 else 0 end
from storage.objects
where bucket_id='pactora-personal-documents'
  and name like '10000000-0000-4000-8000-000000000001/' ||
    current_setting('pactora.test.recycle_document_id') || '/%';

do $test$
begin
  begin
    perform public.prepare_personal_document_deletion(
      '10000000-0000-4000-8000-000000000001',
      current_setting('pactora.test.recycle_document_id')::uuid
    );
    raise exception 'Permanent deletion started during the recovery window';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

select 1 / case when public.restore_personal_document_from_trash(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.recycle_document_id')::uuid
)='active' then 1 else 0 end;
select 1 / case when count(*)=1 and bool_and(status='active')
  and bool_and(status_before_trash is null) and bool_and(purge_after is null)
  then 1 else 0 end
from public.personal_documents
where id=current_setting('pactora.test.recycle_document_id')::uuid;

-- Move it back to trash and age the fixture to exercise the exact expiry boundary.
select public.trash_personal_document(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.recycle_document_id')::uuid
);
update public.personal_documents
set trashed_at=now()-interval '31 days', purge_after=now()-interval '1 second'
where id=current_setting('pactora.test.recycle_document_id')::uuid;

do $test$
begin
  begin
    perform public.restore_personal_document_from_trash(
      '10000000-0000-4000-8000-000000000001',
      current_setting('pactora.test.recycle_document_id')::uuid
    );
    raise exception 'Expired document was restored';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

select public.prepare_personal_document_deletion(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.recycle_document_id')::uuid
);
delete from storage.objects
where bucket_id='pactora-personal-documents'
  and name like '10000000-0000-4000-8000-000000000001/' ||
    current_setting('pactora.test.recycle_document_id') || '/%';
select public.complete_personal_document_deletion(
  '10000000-0000-4000-8000-000000000001',
  current_setting('pactora.test.recycle_document_id')::uuid
);
select 1 / case when count(*)=1 and bool_and(status='deleted')
  then 1 else 0 end
from public.personal_documents
where id=current_setting('pactora.test.recycle_document_id')::uuid;

select 1 / case when not has_function_privilege(
  'authenticated','public.trash_personal_document(uuid,uuid)','EXECUTE'
) and not has_function_privilege(
  'authenticated','public.restore_personal_document_from_trash(uuid,uuid)','EXECUTE'
) then 1 else 0 end;

-- Contract sentinels consumed by scripts/check-migrations.mjs.
-- Personal document trash is a service-role transition.
-- A personal document is recoverable for 30 days.
-- Permanent purge is rejected before the recovery deadline.
-- A trashed document restores to its previous active or archived state.
-- Expired personal documents can be purged through the existing idempotent storage cleanup.
-- Personal trash revokes shares immediately and preserves private files during recovery.
reset role;

-- Supplier portal: bearer links are one-way stored, revocable, bounded and response-once.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_purchase_order_supplier_portal_link(
  :'org_a',current_setting('pactora.test.purchase_order_id')::uuid,14
) as supplier_portal_token_one \gset
select encode(public.digest(:'supplier_portal_token_one','sha256'),'hex') as supplier_portal_hash_one \gset
reset role;
select 1 / case when count(*)=1 and min(token_hash)=:'supplier_portal_hash_one'
  and min(revoked_at) is null and min(max_accesses)=100
then 1 else 0 end
from public.purchase_order_supplier_portal_tokens
where purchase_order_id=current_setting('pactora.test.purchase_order_id')::uuid;
set role authenticated;
do $test$
begin
  begin
    perform token_hash from public.purchase_order_supplier_portal_tokens;
    raise exception 'Authenticated user unexpectedly read supplier portal token records';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

select public.create_purchase_order_supplier_portal_link(
  :'org_a',current_setting('pactora.test.purchase_order_id')::uuid,7
) as supplier_portal_token_two \gset
select encode(public.digest(:'supplier_portal_token_two','sha256'),'hex') as supplier_portal_hash_two \gset
reset role;
select 1 / case when count(*)=1 and min(revoked_at) is not null
then 1 else 0 end
from public.purchase_order_supplier_portal_tokens
where token_hash=:'supplier_portal_hash_one';

reset role;
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select 1 / case when public.resolve_purchase_order_supplier_portal(:'supplier_portal_hash_one') is null
then 1 else 0 end;
select 1 / case when public.resolve_purchase_order_supplier_portal(:'supplier_portal_hash_two')->>'organization_name'='PACTORA Test Org SARL'
  and public.resolve_purchase_order_supplier_portal(:'supplier_portal_hash_two')->'order'->>'order_number' is not null
then 1 else 0 end;
select public.respond_to_purchase_order_supplier_portal(:'supplier_portal_hash_two','accepted','Confirmed by supplier.',null) as supplier_response_id \gset
select set_config('pactora.test.supplier_hash_two', :'supplier_portal_hash_two', false);
select set_config('pactora.test.supplier_response_id', :'supplier_response_id', false);
select 1 / case when public.resolve_purchase_order_supplier_portal(:'supplier_portal_hash_two')->>'already_responded'='true' then 1 else 0 end;
do $test$
begin
  begin
    perform public.respond_to_purchase_order_supplier_portal(
      current_setting('pactora.test.supplier_hash_two'),'accepted',null,null
    );
    raise exception 'A second supplier response on the same capability was accepted';
  exception when check_violation then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select 1 / case when jsonb_array_length(public.list_purchase_order_supplier_responses(:'org_a'))=1
  and public.list_purchase_order_supplier_responses(:'org_a')->0->>'decision'='accepted'
then 1 else 0 end;
do $test$
begin
  begin
    perform public.resolve_purchase_order_supplier_portal('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');
    raise exception 'Authenticated user unexpectedly resolved a public supplier token';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select public.revoke_purchase_order_supplier_portal_links(:'org_a',current_setting('pactora.test.purchase_order_id')::uuid);
reset role;
do $test$
begin
  begin
    update public.purchase_order_supplier_responses set message='tampered'
    where id=current_setting('pactora.test.supplier_response_id')::uuid;
    raise exception 'Supplier response history was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.purchase_order_supplier_responses where id=current_setting('pactora.test.supplier_response_id')::uuid;
    raise exception 'Supplier response history was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select 1 / case when public.resolve_purchase_order_supplier_portal(:'supplier_portal_hash_two') is null
then 1 else 0 end;
reset role;


-- Supplier response review is a separate append-only internal decision trail.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.review_purchase_order_supplier_response(
  :'org_a', current_setting('pactora.test.purchase_order_id')::uuid,
  current_setting('pactora.test.supplier_response_id')::uuid,
  'acknowledged', 'Supplier confirmation reviewed.'
) as supplier_review_one \gset
select set_config('pactora.test.supplier_review_one', :'supplier_review_one', false);
select 1 / case when
  public.list_purchase_order_supplier_responses(:'org_a')->0->'review'->>'status'='acknowledged'
  and public.list_purchase_order_supplier_responses(:'org_a')->0->'review'->>'reviewed_by'='10000000-0000-4000-8000-000000000001'
then 1 else 0 end;
select public.review_purchase_order_supplier_response(
  :'org_a', current_setting('pactora.test.purchase_order_id')::uuid,
  current_setting('pactora.test.supplier_response_id')::uuid,
  'follow_up_required', 'Confirm the revised delivery schedule.'
) as supplier_review_two \gset
select 1 / case when
  public.list_purchase_order_supplier_responses(:'org_a')->0->'review'->>'status'='follow_up_required'
then 1 else 0 end;
-- The review ledger is intentionally unreadable to authenticated users; inspect it as database owner.
reset role;
select 1 / case when count(*)=2 then 1 else 0 end
from public.purchase_order_supplier_response_reviews
where supplier_response_id=current_setting('pactora.test.supplier_response_id')::uuid;
set role authenticated;
do $test$
begin
  begin
    perform public.review_purchase_order_supplier_response(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      current_setting('pactora.test.supplier_response_id')::uuid,
      'follow_up_required', '   '
    );
    raise exception 'Follow-up review without a meaningful note was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.review_purchase_order_supplier_response(
      current_setting('pactora.test.org_b')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      current_setting('pactora.test.supplier_response_id')::uuid,
      'acknowledged', null
    );
    raise exception 'A response from another tenant was reviewed cross-tenant';
  exception when insufficient_privilege or no_data_found then null;
  end;
end;
$test$;
set role postgres;
do $test$
begin
  begin
    update public.purchase_order_supplier_response_reviews
    set note='tampered'
    where id=current_setting('pactora.test.supplier_review_one')::uuid;
    raise exception 'Supplier response review history was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.purchase_order_supplier_response_reviews
    where id=current_setting('pactora.test.supplier_review_one')::uuid;
    raise exception 'Supplier response review history was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;
select 1 / case when count(*)=2
  and bool_and(action='procurement.supplier_response_reviewed')
  and bool_and(not (metadata ? 'note'))
then 1 else 0 end
from public.audit_logs
where entity_type='purchase_order_supplier_response'
  and entity_id=current_setting('pactora.test.supplier_response_id')::uuid
  and action='procurement.supplier_response_reviewed';
reset role;

-- Goods receipt quality inspection: split delivered quantities into accepted and rejected amounts.
select r.id as inspection_receipt_id, grl.id as inspection_receipt_line_id
from public.goods_receipts r
join public.goods_receipt_lines grl on grl.receipt_id=r.id
where r.purchase_order_id=:'procurement_order_id'
order by r.created_at desc, grl.created_at desc
limit 1 \gset
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select set_config('pactora.test.org_a', :'org_a', false);
select set_config('pactora.test.inspection_receipt_id', :'inspection_receipt_id', false);
select set_config('pactora.test.inspection_receipt_line_id', :'inspection_receipt_line_id', false);
select public.record_goods_receipt_inspection(
  :'org_a', :'inspection_receipt_id', :'inspection_receipt_line_id', 'accepted', 0.5, null
) as accepted_inspection_id \gset
select public.record_goods_receipt_inspection(
  :'org_a', :'inspection_receipt_id', :'inspection_receipt_line_id', 'rejected', 0.5, 'Packaging arrived damaged.'
) as rejected_inspection_id \gset
do $test$
begin
  begin
    perform public.record_goods_receipt_inspection(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.inspection_receipt_id')::uuid,
      current_setting('pactora.test.inspection_receipt_line_id')::uuid,
      'rejected', 0.1, null
    );
    raise exception 'A rejected inspection without a reason was accepted';
  exception when invalid_parameter_value then null;
  end;
  begin
    perform public.record_goods_receipt_inspection(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.inspection_receipt_id')::uuid,
      current_setting('pactora.test.inspection_receipt_line_id')::uuid,
      'accepted', 0.6, null
    );
    raise exception 'Inspection accepted more than the uninspected delivered quantity';
  exception when check_violation then null;
  end;
end;
$test$;
select set_config('pactora.test.inspection_receipt_id', :'inspection_receipt_id', false);
select set_config('pactora.test.inspection_receipt_line_id', :'inspection_receipt_line_id', false);
select set_config('pactora.test.accepted_inspection_id', :'accepted_inspection_id', false);
select set_config('pactora.test.rejected_inspection_id', :'rejected_inspection_id', false);
reset role;
select 1 / case when count(*)=2
  and sum(quantity)=1.0
  and count(*) filter(where disposition='accepted')=1
  and count(*) filter(where disposition='rejected' and reason='Packaging arrived damaged.')=1
then 1 else 0 end
from public.goods_receipt_inspections
where receipt_line_id=current_setting('pactora.test.inspection_receipt_line_id')::uuid;
select 1 / case when count(*)=2
  and bool_and(action='procurement.receipt_inspected')
then 1 else 0 end
from public.audit_logs
where entity_type='goods_receipt_inspection'
  and entity_id in (
    current_setting('pactora.test.accepted_inspection_id')::uuid,
    current_setting('pactora.test.rejected_inspection_id')::uuid
  );
set role postgres;
do $test$
begin
  begin
    update public.goods_receipt_inspections set reason='tampered'
    where id=current_setting('pactora.test.rejected_inspection_id')::uuid;
    raise exception 'Goods receipt inspection history was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.goods_receipt_inspections
    where id=current_setting('pactora.test.accepted_inspection_id')::uuid;
    raise exception 'Goods receipt inspection history was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;
reset role;

-- Three-way supplier invoice match: bill lines must equal approved terms and accepted goods.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_expense_with_lines(
  :'org_a', :'procurement_supplier_id', 'supplies', 'Supplier invoice for accepted goods',
  current_date, current_date+30, 'XOF', 'Three-way match integration test',
  '[{"description":"Test item","quantity":0.5,"unit_price_minor":10000,"tax_rate":18}]'::jsonb
) as matched_expense_id \gset
select set_config('pactora.test.matched_expense_id', :'matched_expense_id', false);
select set_config('pactora.test.matched_expense_line_id',
  (select id::text from public.expense_lines where expense_id=:'matched_expense_id' limit 1),false);
select set_config('pactora.test.procurement_order_line_id',
  (select id::text from public.purchase_order_lines where purchase_order_id=:'procurement_order_id' limit 1),false);
select public.reconcile_purchase_order_expense(
  :'org_a', :'procurement_order_id', :'matched_expense_id',
  jsonb_build_array(jsonb_build_object(
    'expense_line_id',current_setting('pactora.test.matched_expense_line_id'),
    'purchase_order_line_id',current_setting('pactora.test.procurement_order_line_id'),
    'quantity',0.5
  ))
);
select 1 / case when count(*)=1 and min(purchase_order_id::text)=:'procurement_order_id'
then 1 else 0 end
from public.expenses where id=:'matched_expense_id';
select 1 / case when count(*)=1 and min(quantity)=0.5
  and min(unit_price_minor)=10000 and min(tax_rate)=18
then 1 else 0 end
from public.purchase_order_expense_line_matches
where expense_id=:'matched_expense_id';
select 1 / case when count(*) filter(where action='procurement.supplier_bill_reconciled')=1
then 1 else 0 end
from public.audit_logs where entity_type='expense' and entity_id=:'matched_expense_id';

-- A bill line cannot consume more accepted stock than remains after earlier matches.
select public.create_expense_with_lines(
  :'org_a', :'procurement_supplier_id', 'supplies', 'Supplier invoice exceeding accepted goods',
  current_date, current_date+30, 'XOF', null,
  '[{"description":"Test item","quantity":0.6,"unit_price_minor":10000,"tax_rate":18}]'::jsonb
) as excessive_expense_id \gset
select set_config('pactora.test.excessive_expense_id', :'excessive_expense_id', false);
select set_config('pactora.test.excessive_expense_line_id',
  (select id::text from public.expense_lines where expense_id=:'excessive_expense_id' limit 1),false);
do $test$
begin
  begin
    perform public.reconcile_purchase_order_expense(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      current_setting('pactora.test.excessive_expense_id')::uuid,
      jsonb_build_array(jsonb_build_object(
        'expense_line_id',current_setting('pactora.test.excessive_expense_line_id'),
        'purchase_order_line_id',current_setting('pactora.test.procurement_order_line_id'),
        'quantity',0.6
      ))
    );
    raise exception 'Invoice exceeding accepted goods was reconciled';
  exception when check_violation then null;
  end;
end;
$test$;

-- A unit-price deviation is held for human resolution, never silently matched.
select public.create_expense_with_lines(
  :'org_a', :'procurement_supplier_id', 'supplies', 'Supplier invoice with price variance',
  current_date, current_date+30, 'XOF', null,
  '[{"description":"Test item","quantity":0.5,"unit_price_minor":10001,"tax_rate":18}]'::jsonb
) as variance_expense_id \gset
select set_config('pactora.test.variance_expense_id', :'variance_expense_id', false);
select set_config('pactora.test.variance_expense_line_id',
  (select id::text from public.expense_lines where expense_id=:'variance_expense_id' limit 1),false);
do $test$
begin
  begin
    perform public.reconcile_purchase_order_expense(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      current_setting('pactora.test.variance_expense_id')::uuid,
      jsonb_build_array(jsonb_build_object(
        'expense_line_id',current_setting('pactora.test.variance_expense_line_id'),
        'purchase_order_line_id',current_setting('pactora.test.procurement_order_line_id'),
        'quantity',0.5
      ))
    );
    raise exception 'Invoice with a unit-price deviation was reconciled';
  exception when check_violation then null;
  end;
end;
$test$;
reset role;
set role postgres;
do $test$
begin
  begin
    update public.purchase_order_expense_line_matches
    set quantity=0.4
    where expense_id=current_setting('pactora.test.matched_expense_id')::uuid;
    raise exception 'Three-way match history was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.purchase_order_expense_line_matches
    where expense_id=current_setting('pactora.test.matched_expense_id')::uuid;
    raise exception 'Three-way match history was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;
reset role;

set role postgres;
do $test$
begin
  begin
    update public.expenses set status='void'
    where id=current_setting('pactora.test.matched_expense_id')::uuid;
    raise exception 'A reconciled supplier bill was voided';
  exception when check_violation then null;
  end;
  begin
    update public.expense_lines set description='tampered'
    where expense_id=current_setting('pactora.test.matched_expense_id')::uuid;
    raise exception 'A reconciled supplier bill line was mutable';
  exception when check_violation then null;
  end;
  begin
    delete from public.expense_lines
    where expense_id=current_setting('pactora.test.matched_expense_id')::uuid;
    raise exception 'A reconciled supplier bill line was deletable';
  exception when check_violation then null;
  end;
end;
$test$;
reset role;

-- Supplier claim lifecycle: open against a rejected inspection, obtain a supplier reply,
-- request follow-up, resolve with an evidenced credit note, then close the case.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.open_purchase_order_supplier_claim(
  :'org_a',current_setting('pactora.test.purchase_order_id')::uuid,
  'quality_rejection','high','supplier_credit_note','Damaged packaging on delivered goods',
  'The inspection identified damaged packaging on the delivered lot. Please confirm a credit or replacement.',
  current_setting('pactora.test.procurement_order_line_id')::uuid,
  current_setting('pactora.test.inspection_receipt_line_id')::uuid,
  current_setting('pactora.test.rejected_inspection_id')::uuid,
  0.5,5000,now()+interval '7 days'
) as supplier_claim_id \gset
select set_config('pactora.test.supplier_claim_id', :'supplier_claim_id', false);
select 1 / case when count(*)=1 and min(status)='open' and min(category)='quality_rejection'
then 1 else 0 end
from public.purchase_order_supplier_claims where id=:'supplier_claim_id';
select 1 / case when count(*)=1 and min(event_type)='claim_opened'
then 1 else 0 end
from public.purchase_order_supplier_claim_events where claim_id=:'supplier_claim_id';
select 1 / case when count(*)=1 and min(action)='procurement.supplier_claim_opened'
then 1 else 0 end
from public.audit_logs where entity_type='purchase_order_supplier_claim' and entity_id=:'supplier_claim_id';

do $test$
begin
  begin
    perform public.open_purchase_order_supplier_claim(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      'quality_rejection','normal','replacement_goods','Quality claim without proof',
      'This must not be allowed without a rejected inspection.',null,null,null,0.1,null,null
    );
    raise exception 'Supplier claim without rejected inspection was accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$test$;

do $test$
begin
  begin
    perform public.open_purchase_order_supplier_claim(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      'quality_rejection','normal','replacement_goods','Excessive rejected quantity',
      'Claimed amount exceeds the rejected inspection evidence.',
      current_setting('pactora.test.procurement_order_line_id')::uuid,
      current_setting('pactora.test.inspection_receipt_line_id')::uuid,
      current_setting('pactora.test.rejected_inspection_id')::uuid,
      0.6,null,null
    );
    raise exception 'Supplier claim exceeded rejected inspection quantity';
  exception when check_violation then null;
  end;
  begin
    perform public.open_purchase_order_supplier_claim(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      'short_delivery','normal','replacement_goods','Excessive short delivery quantity',
      'Claimed quantity exceeds the unreceived order balance.',
      current_setting('pactora.test.procurement_order_line_id')::uuid,
      null,null,0.1,null,null
    );
    raise exception 'Supplier claim exceeded unreceived order balance';
  exception when check_violation then null;
  end;
end;
$test$;

-- Demote the procurement approver to a regular member before checking manager-only claim permissions.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.update_org_member(:'org_a','20000000-0000-4000-8000-000000000002','member','active');

-- A regular member cannot create or resolve supplier claims.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);
do $test$
begin
  begin
    perform public.open_purchase_order_supplier_claim(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.purchase_order_id')::uuid,
      'other','normal','written_explanation','Member claim denied',
      'A member must not open a supplier claim.',null,null,null,null,null,null
    );
    raise exception 'A non-manager opened a supplier claim';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when count(*)=0 then 1 else 0 end
from public.purchase_order_supplier_claims
where id=current_setting('pactora.test.supplier_claim_id')::uuid;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

-- Only managers can see claims; bearer tokens are never directly readable.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
do $test$
begin
  begin
    perform token_hash from public.purchase_order_supplier_claim_portal_tokens;
    raise exception 'Authenticated user unexpectedly read supplier claim bearer tokens';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
select public.create_purchase_order_supplier_claim_link(:'org_a',:'supplier_claim_id',14) as claim_token_one \gset
select encode(public.digest(:'claim_token_one','sha256'),'hex') as claim_hash_one \gset
select public.create_purchase_order_supplier_claim_link(:'org_a',:'supplier_claim_id',7) as claim_token_two \gset
select encode(public.digest(:'claim_token_two','sha256'),'hex') as claim_hash_two \gset
select set_config('pactora.test.claim_hash_two', :'claim_hash_two', false);
reset role;
select 1 / case when count(*)=1 and min(revoked_at) is not null
then 1 else 0 end
from public.purchase_order_supplier_claim_portal_tokens where token_hash=:'claim_hash_one';

reset role;
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select 1 / case when public.resolve_purchase_order_supplier_claim_portal(:'claim_hash_one') is null
then 1 else 0 end;
do $test$
declare portal_payload jsonb;
begin
  portal_payload:=public.resolve_purchase_order_supplier_claim_portal(current_setting('pactora.test.claim_hash_two'));
  if portal_payload->>'already_responded'<>'false' then
    raise exception 'Supplier claim portal unexpectedly shows an existing response';
  end if;
  if portal_payload ? 'resolution_note' then
    raise exception 'Supplier claim portal exposed an internal note';
  end if;
end;
$test$;
select public.respond_to_purchase_order_supplier_claim(
  :'claim_hash_two','propose_resolution','supplier_credit_note',4500,
  'We acknowledge the packaging issue and propose a supplier credit.'
) as claim_response_id \gset
select set_config('pactora.test.claim_response_id', :'claim_response_id', false);
reset role;
select 1 / case when count(*)=1 and min(action)='procurement.supplier_claim_response_received'
then 1 else 0 end
from public.audit_logs where entity_type='purchase_order_supplier_claim'
  and entity_id=:'supplier_claim_id' and action='procurement.supplier_claim_response_received';
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
do $test$
begin
  begin
    perform public.respond_to_purchase_order_supplier_claim(
      current_setting('pactora.test.claim_hash_two'),'accept_claim',null,null,'Second response must be rejected.'
    );
    raise exception 'A second supplier claim response on the same link was accepted';
  exception when check_violation then null;
  end;
end;
$test$;
select 1 / case when public.resolve_purchase_order_supplier_claim_portal(:'claim_hash_two')->>'already_responded'='true'
then 1 else 0 end;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.review_purchase_order_supplier_claim(:'org_a',:'supplier_claim_id','start_review',null,null,null,null);
select public.review_purchase_order_supplier_claim(:'org_a',:'supplier_claim_id','request_follow_up','Please provide the credit note issuance date.',null,null,null);
select public.create_purchase_order_supplier_claim_link(:'org_a',:'supplier_claim_id',7) as claim_token_three \gset
select encode(public.digest(:'claim_token_three','sha256'),'hex') as claim_hash_three \gset
select set_config('pactora.test.claim_hash_three', :'claim_hash_three', false);
reset role;
set role service_role;
select set_config('request.jwt.claims','{"role":"service_role"}',false);
select 1 / case when public.resolve_purchase_order_supplier_claim_portal(:'claim_hash_two') is null
then 1 else 0 end;
do $test$
declare portal_payload jsonb;
begin
  portal_payload:=public.resolve_purchase_order_supplier_claim_portal(current_setting('pactora.test.claim_hash_three'));
  if portal_payload->>'already_responded'<>'false' then
    raise exception 'A renewed claim link was blocked by an earlier supplier response';
  end if;
end;
$test$;
select public.respond_to_purchase_order_supplier_claim(
  :'claim_hash_three','contest_claim',null,null,'We contest the requested amount but agree to issue a credit note.'
);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.review_purchase_order_supplier_claim(
  :'org_a',:'supplier_claim_id','resolve',
  'Supplier credit note received and checked against the disputed quantity.',
  'supplier_credit_note_received','AV-FOURN-2026-0042',4500
);
select 1 / case when count(*)=1 and min(status)='resolved'
  and min(resolution_code)='supplier_credit_note_received'
  and min(supplier_credit_note_reference)='AV-FOURN-2026-0042'
  and min(supplier_credit_amount_minor)=4500
then 1 else 0 end
from public.purchase_order_supplier_claims where id=:'supplier_claim_id';

-- A received credit note is posted atomically from the resolved claim to the supplier-credit ledger.
select id as supplier_credit_note_id from public.supplier_credit_notes
where source_claim_id=:'supplier_claim_id'
  and credit_note_reference='AV-FOURN-2026-0042'
  and amount_minor=4500 and currency='XOF' \gset
select set_config('pactora.test.supplier_credit_note_id', :'supplier_credit_note_id', false);
select 1 / case when count(*)=1
  and bool_and(supplier_contact_id=(select supplier_contact_id from public.purchase_orders
    where id=current_setting('pactora.test.purchase_order_id')::uuid))
then 1 else 0 end
from public.supplier_credit_notes where id=:'supplier_credit_note_id';

-- The supplier-credit register is tenant-isolated, including its source evidence.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when count(*)=0 then 1 else 0 end
from public.supplier_credit_notes where id=current_setting('pactora.test.supplier_credit_note_id')::uuid;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

-- Apply the credit note in two immutable allocations, then settle the residual in cash.
select public.create_expense_with_lines(
  :'org_a',
  (select supplier_contact_id from public.purchase_orders where id=current_setting('pactora.test.purchase_order_id')::uuid),
  'supplies','Supplier credit allocation integration test',current_date,current_date+7,
  'XOF',null,'[{"description":"Supplier invoice settlement","quantity":1,"unit_price_minor":6000,"tax_rate":0}]'::jsonb
) as supplier_credit_expense_id \gset
select set_config('pactora.test.supplier_credit_expense_id', :'supplier_credit_expense_id', false);
-- The expense creator (organization owner) must not approve their own expense.
-- Promote the second organization member to manager, approve independently, then return to the owner for settlement.
select public.update_org_member(:'org_a','20000000-0000-4000-8000-000000000002','manager','active');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test","role":"authenticated"}',false);
select public.approve_expense(:'org_a',:'supplier_credit_expense_id');
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test","role":"authenticated"}',false);
select public.apply_supplier_credit_note(:'org_a',:'supplier_credit_note_id',:'supplier_credit_expense_id',3000)
  as supplier_credit_allocation_one \gset
select set_config('pactora.test.supplier_credit_allocation_one', :'supplier_credit_allocation_one', false);
select 1 / case when count(*)=1 and min(status)='partially_paid'
then 1 else 0 end from public.expenses where id=:'supplier_credit_expense_id';
do $test$
begin
  begin
    perform public.apply_supplier_credit_note(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.supplier_credit_note_id')::uuid,
      current_setting('pactora.test.supplier_credit_expense_id')::uuid,2000
    );
    raise exception 'Supplier credit over-allocation was accepted';
  exception when check_violation then null;
  end;
end;
$test$;
select public.apply_supplier_credit_note(:'org_a',:'supplier_credit_note_id',:'supplier_credit_expense_id',1500)
  as supplier_credit_allocation_two \gset
select set_config('pactora.test.supplier_credit_allocation_two', :'supplier_credit_allocation_two', false);
do $test$
begin
  begin
    perform public.record_expense_payment(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.supplier_credit_expense_id')::uuid,
      1501,current_date,'cash',null,null
    );
    raise exception 'Cash payment ignored the supplier credit-adjusted payable';
  exception when check_violation then null;
  end;
end;
$test$;
select public.record_expense_payment(
  :'org_a',:'supplier_credit_expense_id',1500,current_date,'bank_transfer','CREDIT-RESIDUAL','Residual after supplier credit'
);
select 1 / case when count(*)=1 and min(status)='paid'
then 1 else 0 end from public.expenses where id=:'supplier_credit_expense_id';
select 1 / case when count(*)=1
  and min(credited_minor)=4500
  and min(remaining_minor)=min(budgeted_minor)-min(committed_minor)+min(credited_minor)
then 1 else 0 end
from public.expense_budget_performance
where budget_id=(select id from public.expense_budgets where name='Operating budget revised')
  and category='supplies';
select 1 / case when count(*)=2 and sum(amount_minor)=4500
then 1 else 0 end from public.supplier_credit_note_allocations where credit_note_id=:'supplier_credit_note_id';
select 1 / case when count(*)=1 and sum(amount_minor)=1500
then 1 else 0 end from public.expense_payments where expense_id=:'supplier_credit_expense_id';
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when count(*)=0 then 1 else 0 end
from public.supplier_credit_note_allocations
where credit_note_id=(select id from public.supplier_credit_notes
  where credit_note_reference='AV-FOURN-2026-0042' limit 1);
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select 1 / case when count(*)=2 and min(action)='finance.supplier_credit_applied'
then 1 else 0 end from public.audit_logs
where action='finance.supplier_credit_applied'
  and entity_id in (:'supplier_credit_allocation_one',:'supplier_credit_allocation_two');

select public.review_purchase_order_supplier_claim(:'org_a',:'supplier_claim_id','close',null,null,null,null);
select 1 / case when count(*)=1 and min(status)='closed' and min(resolution_code)='supplier_credit_note_received'
then 1 else 0 end
from public.purchase_order_supplier_claims where id=:'supplier_claim_id';
select 1 / case when count(*) filter(where action='procurement.supplier_claim_reviewed')=4
then 1 else 0 end
from public.audit_logs where entity_type='purchase_order_supplier_claim' and entity_id=:'supplier_claim_id';

-- Immutable supplier replies and claim events cannot be edited or deleted.
reset role;
set role postgres;
do $test$
begin
  begin
    update public.purchase_order_supplier_claim_responses set message='tampered'
    where id=current_setting('pactora.test.claim_response_id')::uuid;
    raise exception 'Supplier claim response history was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.purchase_order_supplier_claim_responses
    where id=current_setting('pactora.test.claim_response_id')::uuid;
    raise exception 'Supplier claim response history was deletable';
  exception when sqlstate '55000' then null;
  end;
  begin
    update public.purchase_order_supplier_claim_events set note='tampered'
    where claim_id=current_setting('pactora.test.supplier_claim_id')::uuid;
    raise exception 'Supplier claim event history was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.purchase_order_supplier_claim_events
    where claim_id=current_setting('pactora.test.supplier_claim_id')::uuid;
    raise exception 'Supplier claim event history was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;
reset role;


-- Expense source evidence: tenant-scoped private object, checksum registry and append-only metadata.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.create_expense_with_lines(
  :'org_a', null, 'supplies', 'Expense evidence integration test',
  current_date, null, 'XOF', null,
  '[{"description":"Receipt source test","quantity":1,"unit_price_minor":1000,"tax_rate":0}]'::jsonb
) as evidence_test_expense_id \gset
select gen_random_uuid() as evidence_test_file_id \gset
select set_config('pactora.test.evidence_expense_id', :'evidence_test_expense_id', false);
select set_config('pactora.test.evidence_file_id', :'evidence_test_file_id', false);
select set_config(
  'pactora.test.evidence_path',
  :'org_a' || '/' || :'evidence_test_expense_id' || '/' || :'evidence_test_file_id' || '.pdf',
  false
);

insert into storage.objects (bucket_id, name)
values ('pactora-expense-evidence', current_setting('pactora.test.evidence_path'));

select public.register_expense_attachment(
  :'org_a', :'evidence_test_expense_id',
  current_setting('pactora.test.evidence_path'),
  'supplier-receipt.pdf', 'application/pdf', 1024, repeat('a',64)
) as evidence_test_attachment_id \gset
select set_config('pactora.test.evidence_attachment_id', :'evidence_test_attachment_id', false);

select 1 / case when count(*)=1
  and min(checksum_sha256)=repeat('a',64)
  and min(mime_type)='application/pdf'
then 1 else 0 end
from public.expense_attachments
where id=:'evidence_test_attachment_id'
  and organization_id=:'org_a'
  and expense_id=:'evidence_test_expense_id';

select 1 / case when count(*)=1
then 1 else 0 end
from public.audit_logs
where action='expense.attachment_added'
  and entity_id=:'evidence_test_attachment_id'
  and metadata->>'expense_id'=:'evidence_test_expense_id';

-- Registered source evidence cannot be altered or removed.
reset role;
set role postgres;
do $test$
begin
  begin
    update public.expense_attachments
    set original_filename='tampered.pdf'
    where id=current_setting('pactora.test.evidence_attachment_id')::uuid;
    raise exception 'Expense evidence metadata unexpectedly changed';
  exception when check_violation then null;
  end;
  begin
    delete from public.expense_attachments
    where id=current_setting('pactora.test.evidence_attachment_id')::uuid;
    raise exception 'Expense evidence metadata unexpectedly deleted';
  exception when check_violation then null;
  end;
end;
$test$;

-- A different tenant cannot list the evidence metadata or private object.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when count(*)=0 then 1 else 0 end
from public.expense_attachments
where id=:'evidence_test_attachment_id';
select 1 / case when count(*)=0 then 1 else 0 end
from storage.objects
where bucket_id='pactora-expense-evidence'
  and name=current_setting('pactora.test.evidence_path');
reset role;

-- Supplier credit evidence and its applications are append-only.
reset role;
set role postgres;
do $test$
declare credit_id uuid;
begin
  select id into credit_id from public.supplier_credit_notes
    where credit_note_reference='AV-FOURN-2026-0042' limit 1;
  if credit_id is null then raise exception 'Supplier credit note fixture is missing'; end if;
  begin
    update public.supplier_credit_notes set note='tampered' where id=credit_id;
    raise exception 'Supplier credit note was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.supplier_credit_notes where id=credit_id;
    raise exception 'Supplier credit note was deletable';
  exception when sqlstate '55000' then null;
  end;
  begin
    update public.supplier_credit_note_allocations set amount_minor=1
    where id=(select id from public.supplier_credit_note_allocations
      where credit_note_id=credit_id order by allocated_at,id limit 1);
    raise exception 'Supplier credit allocation was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.supplier_credit_note_allocations
    where id=(select id from public.supplier_credit_note_allocations
      where credit_note_id=credit_id order by allocated_at desc,id desc limit 1);
    raise exception 'Supplier credit allocation was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;

-- Supplier refunds are separate cash receipts and are reflected in treasury, not payable offsets.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.open_purchase_order_supplier_claim(
  :'org_a',current_setting('pactora.test.purchase_order_id')::uuid,
  'quality_rejection','normal','refund','Supplier refund reconciliation test',
  'The supplier agreed to return part of the invoice amount after the rejected goods were verified.',
  current_setting('pactora.test.procurement_order_line_id')::uuid,
  current_setting('pactora.test.inspection_receipt_line_id')::uuid,
  current_setting('pactora.test.rejected_inspection_id')::uuid,
  0.5,3000,null
) as supplier_refund_claim_id \gset
select public.review_purchase_order_supplier_claim(
  :'org_a',:'supplier_refund_claim_id','resolve',
  'Refund of the rejected goods has been confirmed by the supplier.',
  'refund_received',null,null
);
select set_config('pactora.test.supplier_refund_claim_id', :'supplier_refund_claim_id', false);
select balance_minor::numeric as refund_account_before
from public.cash_account_balances where account_id=:'cash_account_main_id' \gset
select set_config('pactora.test.cash_account_main_id', :'cash_account_main_id', false);
select set_config('pactora.test.refund_account_before', :'refund_account_before', false);

select public.record_supplier_refund(
  :'org_a',:'supplier_refund_claim_id',:'cash_account_main_id',
  2000,current_date,'bank_transfer','FOURN-REF-2026-01','Premier versement du remboursement'
) as supplier_refund_first_id \gset
select public.record_supplier_refund(
  :'org_a',:'supplier_refund_claim_id',:'cash_account_main_id',
  1000,current_date,'mobile_money','FOURN-REF-2026-02','Solde du remboursement'
) as supplier_refund_second_id \gset
select set_config('pactora.test.supplier_refund_first_id', :'supplier_refund_first_id', false);
select set_config('pactora.test.supplier_refund_second_id', :'supplier_refund_second_id', false);

select 1 / case when count(*)=2 and sum(amount_minor)=3000
then 1 else 0 end
from public.supplier_refunds where claim_id=:'supplier_refund_claim_id';
select 1 / case when count(*)=2 and sum(amount_minor)=3000
then 1 else 0 end
from public.cash_account_movements
where source_type='supplier_refund' and source_id=:'supplier_refund_claim_id';
select 1 / case when balance_minor::numeric=current_setting('pactora.test.refund_account_before')::numeric+3000
then 1 else 0 end
from public.cash_account_balances where account_id=:'cash_account_main_id';

do $test$
begin
  begin
    perform public.record_supplier_refund(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.supplier_refund_claim_id')::uuid,
      current_setting('pactora.test.cash_account_main_id')::uuid,
      1,current_date,'cash','FOURN-REF-OVER','Must exceed the approved refund'
    );
    raise exception 'Supplier refund exceeded the approved claim amount';
  exception when check_violation then null;
  end;
end;
$test$;
reset role;
set role postgres;
do $test$
begin
  begin
    update public.supplier_refunds set note='tampered'
    where id=current_setting('pactora.test.supplier_refund_first_id')::uuid;
    raise exception 'Supplier refund receipt was mutable';
  exception when sqlstate '55000' then null;
  end;
  begin
    delete from public.supplier_refunds
    where id=current_setting('pactora.test.supplier_refund_second_id')::uuid;
    raise exception 'Supplier refund receipt was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);
select 1 / case when count(*)=2 then 1 else 0 end
from public.supplier_refunds where claim_id=current_setting('pactora.test.supplier_refund_claim_id')::uuid;

-- Use a separate approved claim with an outstanding amount so the permission
-- assertion reaches the authorization guard instead of the amount guard.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.open_purchase_order_supplier_claim(
  :'org_a',current_setting('pactora.test.purchase_order_id')::uuid,
  'other','normal','refund','Supplier refund authorization test',
  'A separate one-unit claim isolates the member permission check.',
  null,null,null,1,1,null
) as supplier_refund_auth_claim_id \gset
select public.review_purchase_order_supplier_claim(
  :'org_a',:'supplier_refund_auth_claim_id','resolve',
  'A one-unit test refund is approved for the authorization assertion.',
  'refund_received',null,null
);
select set_config('pactora.test.supplier_refund_auth_claim_id', :'supplier_refund_auth_claim_id', false);
-- Earlier expense approval fixtures temporarily promote this account.
-- Restore the intended regular-member role before testing refund authorization.
select public.update_org_member(:'org_a','20000000-0000-4000-8000-000000000002','member','active');
select set_config('request.jwt.claim.sub','20000000-0000-4000-8000-000000000002',false);
select set_config('request.jwt.claims','{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}',false);

do $test$
begin
  begin
    perform public.record_supplier_refund(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.supplier_refund_auth_claim_id')::uuid,
      current_setting('pactora.test.cash_account_main_id')::uuid,
      1,current_date,'cash','FOURN-REF-MEMBER','Member cannot post cash receipts'
    );
    raise exception 'A regular member recorded a supplier refund';
  exception when insufficient_privilege then null;
  end;
end;
$test$;
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','30000000-0000-4000-8000-000000000003',false);
select set_config('request.jwt.claims','{"sub":"30000000-0000-4000-8000-000000000003","email":"outsider@example.test"}',false);
select 1 / case when count(*)=0 then 1 else 0 end
from public.supplier_refunds where claim_id=current_setting('pactora.test.supplier_refund_claim_id')::uuid;
reset role;

-- A refund resolution without an approved positive amount is forbidden.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select public.open_purchase_order_supplier_claim(
  :'org_a',current_setting('pactora.test.purchase_order_id')::uuid,
  'other','normal','refund','Refund amount missing',
  'This claim intentionally has no approved amount and must not resolve as a refund.',
  null,null,null,null,null,null
) as supplier_refund_missing_amount_claim_id \gset
select set_config('pactora.test.supplier_refund_missing_amount_claim_id', :'supplier_refund_missing_amount_claim_id', false);
do $test$
begin
  begin
    perform public.review_purchase_order_supplier_claim(
      current_setting('pactora.test.org_a')::uuid,
      current_setting('pactora.test.supplier_refund_missing_amount_claim_id')::uuid,
      'resolve','A positive amount is required for any refund receipt.',
      'refund_received',null,null
    );
    raise exception 'A supplier refund claim resolved without an approved amount';
  exception when check_violation then null;
  end;
end;
$test$;
reset role;


-- Supplier credit notes and cash refunds are posted into the SYSCOHADA general ledger.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);
select id as supplier_payable_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_class=4 and account_type='liability' and is_active and is_postable
order by account_code limit 1 \gset
select id as expense_cost_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_class=6 and account_type='expense' and is_active and is_postable
order by account_code limit 1 \gset
select id as bank_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_class=5 and account_type='asset' and is_active and is_postable and account_code like '52%'
order by account_code limit 1 \gset
select id as mobile_money_gl_account from public.accounting_accounts
where organization_id=:'org_a' and account_code='55' and is_active and is_postable limit 1 \gset
select public.set_accounting_account_mapping(:'org_a','supplier_payable',:'supplier_payable_gl_account');
select public.set_accounting_account_mapping(:'org_a','expense_cost',:'expense_cost_gl_account');
select public.set_accounting_account_mapping(:'org_a','bank',:'bank_gl_account');
select public.set_accounting_account_mapping(:'org_a','mobile_money',:'mobile_money_gl_account');
select public.process_pending_accounting_postings(:'org_a',100) as supplier_financial_postings_processed \gset
select id as supplier_credit_note_gl_source from public.supplier_credit_notes
where credit_note_reference='AV-FOURN-2026-0042' \gset
select 1 / case when exists(
  select 1 from public.accounting_source_postings p join public.accounting_journals j on j.id=p.journal_id
  where p.organization_id=:'org_a' and p.source_type='supplier_credit_note'
    and p.source_id=:'supplier_credit_note_gl_source'::uuid and p.status='posted'
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id
      and l.account_id=:'supplier_payable_gl_account'::uuid and l.side='debit'
      and l.amount_minor=(select amount_minor from public.supplier_credit_notes where id=:'supplier_credit_note_gl_source'))
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id
      and l.account_id=:'expense_cost_gl_account'::uuid and l.side='credit'
      and l.amount_minor=(select amount_minor from public.supplier_credit_notes where id=:'supplier_credit_note_gl_source'))
) then 1 else 0 end;
select 1 / case when exists(
  select 1 from public.accounting_source_postings p join public.accounting_journals j on j.id=p.journal_id
  where p.organization_id=:'org_a' and p.source_type='supplier_refund'
    and p.source_id=:'supplier_refund_first_id'::uuid and p.status='posted'
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id
      and l.account_id=:'bank_gl_account'::uuid and l.side='debit' and l.amount_minor=2000)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id
      and l.account_id=:'supplier_payable_gl_account'::uuid and l.side='credit' and l.amount_minor=2000)
) then 1 else 0 end;
select 1 / case when exists(
  select 1 from public.accounting_source_postings p join public.accounting_journals j on j.id=p.journal_id
  where p.organization_id=:'org_a' and p.source_type='supplier_refund'
    and p.source_id=:'supplier_refund_second_id'::uuid and p.status='posted'
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id
      and l.account_id=:'mobile_money_gl_account'::uuid and l.side='debit' and l.amount_minor=1000)
    and exists(select 1 from public.accounting_journal_lines l where l.journal_id=j.id
      and l.account_id=:'supplier_payable_gl_account'::uuid and l.side='credit' and l.amount_minor=1000)
) then 1 else 0 end;
-- Re-run the manager-only batch processor to assert idempotency without exposing its internal worker.
select public.process_pending_accounting_postings(:'org_a',100) as supplier_financial_postings_rechecked \gset
select 1 / case when count(*)=1 then 1 else 0 end from public.accounting_journals
where organization_id=:'org_a' and source_type='supplier_credit_note' and source_id=:'supplier_credit_note_gl_source'::uuid;
reset role;

