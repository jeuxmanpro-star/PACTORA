\set ON_ERROR_STOP on

-- PACTORA SIGN drawn-signature and final-PDF evidence integration.
-- Reuses the immutable PDF fixture created by assertions.sql.

select o.id as sign_test_org,
       d.id as sign_test_document,
       v.id as sign_test_version,
       v.checksum_sha256 as sign_test_source_checksum
from public.organizations o
join public.documents d on d.organization_id=o.id and d.status='active'
join public.document_versions v
  on v.document_id=d.id and v.organization_id=d.organization_id
where o.slug='pactora-test-org'
  and v.mime_type='application/pdf'
order by v.created_at desc
limit 1
\gset

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

select public.create_signature_envelope(
  :'sign_test_org', :'sign_test_document', :'sign_test_version',
  'Drawn signature integration test', 'Validation of signature image and final artifact.',
  now() + interval '1 day', 'parallel',
  jsonb_build_array(jsonb_build_object(
    'email','drawn-signer@example.test',
    'name','Drawn Signature Signer',
    'order',1,
    'token_hash',encode(extensions.digest(convert_to(repeat('s',43),'UTF8'),'sha256'),'hex')
  ))
) as sign_test_envelope
\gset

select public.send_signature_envelope(:'sign_test_org', :'sign_test_envelope');

-- Signing is denied until the trusted server has recorded the frozen-PDF preview.
select set_config('pactora.test.sign_org', :'sign_test_org', false);
select set_config('pactora.test.sign_envelope', :'sign_test_envelope', false);

do $signature_rpc_privileges$
begin
  if has_function_privilege('anon','public.record_public_signature_with_image(text,text,text,text,text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE')
    or has_function_privilege('authenticated','public.record_public_signature_with_image(text,text,text,text,text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE') then
    raise exception 'Public signature image mutation must not be callable through the Data API';
  end if;
  if has_function_privilege('anon','public.record_public_signature(text,text,text)'::regprocedure,'EXECUTE')
    or has_function_privilege('authenticated','public.record_public_signature(text,text,text)'::regprocedure,'EXECUTE')
    or has_function_privilege('anon','public.record_public_signature_with_optional_location(text,text,text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE')
    or has_function_privilege('authenticated','public.record_public_signature_with_optional_location(text,text,text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE') then
    raise exception 'Internal public-signature helpers must not be callable through the Data API';
  end if;
  if not has_function_privilege('anon','public.record_public_signature_location(text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE')
    or not has_function_privilege('authenticated','public.record_public_signature_location(text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE') then
    raise exception 'The explicit-consent LOCUS capture RPC must remain available to its token-bearing client';
  end if;
  if not has_function_privilege('service_role','public.record_public_signature_with_image(text,text,text,text,text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE') then
    raise exception 'The trusted server role cannot execute the signature mutation';
  end if;
  if not has_function_privilege('service_role','public.record_public_signature_with_optional_location(text,text,text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE')
    or not has_function_privilege('service_role','public.record_public_signature_location(text,text,numeric,numeric,numeric,timestamptz)'::regprocedure,'EXECUTE')
    or not has_function_privilege('service_role','public.record_public_signature(text,text,text)'::regprocedure,'EXECUTE') then
    raise exception 'The trusted server role cannot execute one or more internal signature helpers';
  end if;
end;
$signature_rpc_privileges$;

reset role;
set role service_role;
do $signature_preview_gate$
begin
  begin
    perform public.record_public_signature_with_image(
      repeat('s',43),
      'Drawn Signature Signer',
      'I have reviewed the document and agree to sign it electronically.',
      current_setting('pactora.test.sign_org') || '/' ||
        current_setting('pactora.test.sign_envelope') || '/signatures/' ||
        (select id::text from public.signature_participants
          where envelope_id=current_setting('pactora.test.sign_envelope')::uuid) || '.png',
      repeat('a',64)
    );
    raise exception 'A signature was accepted before the frozen document preview';
  exception when insufficient_privilege then null;
  end;
end;
$signature_preview_gate$;

reset role;
-- Inspect fixture state as the database test owner. The service_role intentionally
-- has no direct table privileges; the preview RPC is tested separately below.
select
  (select status from public.signature_participants where envelope_id=:'sign_test_envelope') as preview_participant_status,
  (select status from public.signature_envelopes where id=:'sign_test_envelope') as preview_envelope_status,
  (select mime_type from public.document_versions where id=:'sign_test_version') as preview_source_mime;

set role service_role;
select set_config('pactora.test.sign_source_checksum', :'sign_test_source_checksum', false);
do $signature_preview_assertion$
declare preview_count integer;
begin
  select count(*) into preview_count
  from public.get_public_signature_preview(repeat('s',43))
  where mime_type='application/pdf'
    and checksum_sha256=current_setting('pactora.test.sign_source_checksum');
  if preview_count<>1 then
    raise exception 'Frozen PDF preview assertion failed (expected one matching preview, received %)', preview_count;
  end if;
end;
$signature_preview_assertion$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

select id as sign_test_participant
from public.signature_participants
where envelope_id=:'sign_test_envelope'
\gset

reset role;
set role service_role;

-- A path outside the exact organization/envelope/participant namespace is rejected.
select set_config('pactora.test.sign_participant', :'sign_test_participant', false);
do $signature_path_guard$
begin
  begin
    perform public.record_public_signature_with_image(
      repeat('s',43),
      'Drawn Signature Signer',
      'I have reviewed the document and agree to sign it electronically.',
      current_setting('pactora.test.sign_org') || '/' ||
        current_setting('pactora.test.sign_envelope') ||
        '/signatures/00000000-0000-4000-8000-000000000000.png',
      repeat('a',64)
    );
    raise exception 'A forged signature image path was accepted';
  exception when invalid_parameter_value then null;
  end;
end;
$signature_path_guard$;

select public.record_public_signature_with_image(
  repeat('s',43),
  'Drawn Signature Signer',
  'I have reviewed the document and agree to sign it electronically.',
  :'sign_test_org' || '/' || :'sign_test_envelope' || '/signatures/' || :'sign_test_participant' || '.png',
  repeat('b',64)
) as signed_envelope
\gset

-- The RPC is executed as service_role, but evidence tables remain private.
-- Inspect the resulting rows as the database owner, not as the service client.
reset role;
select 1 / case when
  :'signed_envelope'::uuid=:'sign_test_envelope'::uuid
  and exists (
    select 1 from public.signature_participants
    where id=:'sign_test_participant'
      and status='signed'
      and signature_method='drawn_signature_png'
      and signature_image_path=:'sign_test_org' || '/' || :'sign_test_envelope' || '/signatures/' || :'sign_test_participant' || '.png'
      and signature_image_sha256=repeat('b',64)
  )
  and exists (
    select 1 from public.signature_envelopes
    where id=:'sign_test_envelope' and status='completed' and completed_at is not null
  )
  and exists (
    select 1 from public.signature_events
    where envelope_id=:'sign_test_envelope'
      and participant_id=:'sign_test_participant'
      and event_type='signature_image_attached'
      and metadata->>'sha256'=repeat('b',64)
  )
then 1 else 0 end;

-- The server-side artifact writer uses its privileged database client; the test
-- runs as the database owner while retaining the authenticated actor claim.
reset role;
-- Persisting the final PDF metadata emits its immutable timeline event atomically.
select gen_random_uuid() as sign_test_artifact
\gset
insert into public.signature_artifacts (
  id, organization_id, envelope_id, artifact_type, storage_path,
  mime_type, byte_size, checksum_sha256, source_checksum_sha256, generated_by
) values (
  :'sign_test_artifact',
  :'sign_test_org',
  :'sign_test_envelope',
  'signed_document',
  :'sign_test_org' || '/' || :'sign_test_envelope' || '/signed-document-' || :'sign_test_artifact' || '.pdf',
  'application/pdf',
  2048,
  repeat('c',64),
  :'sign_test_source_checksum',
  auth.uid()
);

select 1 / case when exists (
  select 1 from public.signature_events
  where envelope_id=:'sign_test_envelope'
    and event_type='signed_document_generated'
    and metadata->>'artifact_id'=:'sign_test_artifact'
    and metadata->>'checksum_sha256'=repeat('c',64)
    and metadata->>'source_checksum_sha256'=:'sign_test_source_checksum'
) then 1 else 0 end;

select set_config('pactora.test.signature_artifact', :'sign_test_artifact', false);
do $signature_artifact_immutable$
begin
  begin
    update public.signature_artifacts
    set byte_size=byte_size+1
    where id=current_setting('pactora.test.signature_artifact')::uuid;
    raise exception 'A signed-document artifact was mutable';
  exception when sqlstate '55000' then null;
  end;
end;
$signature_artifact_immutable$;

do $signature_artifact_delete_guard$
begin
  begin
    delete from public.signature_artifacts
    where id=current_setting('pactora.test.signature_artifact')::uuid;
    raise exception 'A signed-document artifact was deletable';
  exception when sqlstate '55000' then null;
  end;
end;
$signature_artifact_delete_guard$;

-- Expired signing links must stop resolving signer/document metadata, not merely disable the submit button.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',false);
select set_config('request.jwt.claims','{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}',false);

select public.create_signature_envelope(
  :'sign_test_org', :'sign_test_document', :'sign_test_version',
  'Expired signature privacy test', 'Expired links must not reveal signer details.',
  now() + interval '1 second', 'parallel',
  jsonb_build_array(jsonb_build_object(
    'email','expired-signer@example.test',
    'name','Expired Signer',
    'order',1,
    'token_hash',encode(extensions.digest(convert_to(repeat('e',43),'UTF8'),'sha256'),'hex')
  ))
) as expired_sign_test_envelope
\gset
select public.send_signature_envelope(:'sign_test_org', :'expired_sign_test_envelope');

-- Respect the table's invariant that expiry is after creation. Let the short-lived
-- envelope expire naturally instead of mutating its protected timestamp.
select pg_sleep(2);
reset role;
set role anon;
do $expired_signature_privacy$
declare resolved_count integer;
begin
  if not has_function_privilege('anon',
    'public.get_public_signature_request(text)'::regprocedure,'EXECUTE') then
    raise exception 'Anonymous signing-link resolution grant was unexpectedly removed';
  end if;
  select count(*) into resolved_count
  from public.get_public_signature_request(repeat('e',43));
  if resolved_count<>0 then
    raise exception 'Expired signing link still exposes signer or document metadata';
  end if;
end;
$expired_signature_privacy$;

reset role;
\echo "PACTORA SIGN drawn-signature, expiry privacy and final-PDF evidence assertions passed."
