\set ON_ERROR_STOP on

-- Pactora Sign foundation integration contract.
-- Base assertions create the test identities and pactora-test-org.

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select gen_random_uuid() as sign_document_id \gset
select gen_random_uuid() as sign_version_id \gset

insert into public.documents (id, organization_id, title, document_type, created_by)
values (
  :'sign_document_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  'Contrat à signer — intégration',
  'contract',
  auth.uid()
);

insert into storage.objects (bucket_id, name)
values (
  'pactora-private-documents',
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'sign_document_id' || '/' || :'sign_version_id' || '/signature-test.pdf'
);

insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  :'sign_version_id',
  :'sign_document_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  1,
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'sign_document_id' || '/' || :'sign_version_id' || '/signature-test.pdf',
  'signature-test.pdf', 'application/pdf', 1024,
  encode(public.digest('immutable-document-snapshot', 'sha256'), 'hex'),
  auth.uid()
);

select public.create_signature_request(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'sign_document_id',
  :'sign_version_id',
  jsonb_build_array(
    jsonb_build_object(
      'signer_type', 'internal',
      'display_name', 'Membre Pactora',
      'email', 'viewer@example.test',
      'user_id', '20000000-0000-4000-8000-000000000002',
      'signing_order', 1
    ),
    jsonb_build_object(
      'signer_type', 'external',
      'display_name', 'Client externe',
      'email', 'client@example.test',
      'signing_order', 2,
      'invitation_token_hash', encode(public.digest('opaque-token-test-value', 'sha256'), 'hex')
    )
  ),
  now() + interval '7 days'
) as created_signature_request_id \gset

select 1 / case when count(*) = 1
  and min(status) = 'pending'
  and min(document_sha256) = encode(public.digest('immutable-document-snapshot', 'sha256'), 'hex')
  then 1 else 0 end
from public.signature_requests
where id = :'created_signature_request_id';

select 1 / case when count(*) = 2
  and count(*) filter (where signer_type = 'internal' and user_id = '20000000-0000-4000-8000-000000000002') = 1
  and count(*) filter (where signer_type = 'external' and user_id is null and invitation_token_hash is not null) = 1
  then 1 else 0 end
from public.signature_signers
where signature_request_id = :'created_signature_request_id';

-- No raw token value may be persisted.
select 1 / case when count(*) = 0 then 1 else 0 end
from public.signature_signers
where signature_request_id = :'created_signature_request_id'
  and invitation_token_hash = 'opaque-token-test-value';

-- Direct authenticated writes to signing tables are forbidden.
select set_config('pactora.test.signature_request', :'created_signature_request_id', false);
do $test$
begin
  begin
    insert into public.signature_events (
      organization_id, signature_request_id, event_type, actor_user_id, metadata
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      current_setting('pactora.test.signature_request')::uuid, 'forged.event', auth.uid(), '{}'::jsonb
    );
    raise exception 'Authenticated user unexpectedly forged a signature event';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- The owner can inspect the organization-scoped signing dossier.
select 1 / case when count(*) = 1 then 1 else 0 end
from public.signature_events
where signature_request_id = :'created_signature_request_id'
  and event_type = 'signature_request.created';

-- A non-manager member cannot read the manager-only signing dossier.
select public.update_org_member((select id from public.organizations where slug = 'pactora-test-org'), '20000000-0000-4000-8000-000000000002', 'member', 'active');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.signature_requests
where id = :'created_signature_request_id';

reset role;
