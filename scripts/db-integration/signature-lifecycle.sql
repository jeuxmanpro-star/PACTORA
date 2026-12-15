\set ON_ERROR_STOP on

-- Pactora Sign cancellation and invitation renewal regression tests.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select gen_random_uuid() as lifecycle_document_id \gset
select gen_random_uuid() as lifecycle_version_id \gset
insert into public.documents (id, organization_id, title, document_type, created_by)
values (
  :'lifecycle_document_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Contrat lifecycle signatures',
  'contract',
  auth.uid()
);
insert into storage.objects (bucket_id, name)
values (
  'pactora-private-documents',
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'lifecycle_document_id' || '/' || :'lifecycle_version_id' || '/lifecycle.pdf'
);
insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  :'lifecycle_version_id', :'lifecycle_document_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  1,
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'lifecycle_document_id' || '/' || :'lifecycle_version_id' || '/lifecycle.pdf',
  'lifecycle.pdf', 'application/pdf', 512,
  encode(public.digest('lifecycle-document-snapshot', 'sha256'), 'hex'),
  auth.uid()
);

select public.create_signature_request(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'lifecycle_document_id',
  :'lifecycle_version_id',
  jsonb_build_array(jsonb_build_object(
    'signer_type','external',
    'display_name','Destinataire renouvelable',
    'email','renewable@example.test',
    'signing_order',1,
    'invitation_token_hash',encode(public.digest('old-lifecycle-token-ci-0123456789','sha256'),'hex')
  )),
  now() + interval '7 days'
) as renewable_request_id \gset
select id as renewable_signer_id
from public.signature_signers
where signature_request_id = :'renewable_request_id' \gset

-- A manager can rotate the digest; the old bearer token must immediately stop working.
select public.renew_signature_invitation(
  :'renewable_request_id',
  :'renewable_signer_id',
  encode(public.digest('new-lifecycle-token-ci-0123456789','sha256'),'hex'),
  now() + interval '5 days'
);
select 1 / case when
  (select invitation_token_hash = encode(public.digest('new-lifecycle-token-ci-0123456789','sha256'),'hex')
   from public.signature_signers where id = :'renewable_signer_id')
  and (select status = 'pending' from public.signature_signers where id = :'renewable_signer_id')
  then 1 else 0 end;

reset role;
set role anon;
do $test$
begin
  begin
    perform public.respond_to_signature_invitation('old-lifecycle-token-ci-0123456789','view',null,false);
    raise exception 'Old invitation token unexpectedly remained valid after renewal';
  exception when no_data_found then null;
  end;
end;
$test$;

-- The replacement token works, then manager cancellation revokes it atomically.
select 1 / case when
  (public.respond_to_signature_invitation('new-lifecycle-token-ci-0123456789','view',null,false) ->> 'result') = 'viewed'
  then 1 else 0 end;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.cancel_signature_request(:'renewable_request_id', 'Test de révocation');
select 1 / case when
  (select status = 'cancelled' from public.signature_requests where id = :'renewable_request_id')
  and (select status = 'revoked' from public.signature_signers where id = :'renewable_signer_id')
  then 1 else 0 end;

reset role;
set role anon;
do $test$
begin
  begin
    perform public.respond_to_signature_invitation('new-lifecycle-token-ci-0123456789','view',null,false);
    raise exception 'Invitation token unexpectedly remained valid after request cancellation';
  exception when no_data_found then null;
  end;
end;
$test$;

reset role;
