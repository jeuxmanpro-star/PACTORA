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
select set_config('pactora.test.sign_document_id', :'sign_document_id', false);
select set_config('pactora.test.sign_version_id', :'sign_version_id', false);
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

-- Authenticated clients cannot mutate or delete immutable signature history.
do $test$
begin
  begin
    update public.signature_events
    set metadata = '{"tampered":true}'::jsonb
    where signature_request_id = current_setting('pactora.test.signature_request')::uuid;
    raise exception 'Authenticated user unexpectedly updated signature history';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.signature_events
    where signature_request_id = current_setting('pactora.test.signature_request')::uuid;
    raise exception 'Authenticated user unexpectedly deleted signature history';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Duplicate signer order must roll back the entire request atomically.
do $test$
begin
  begin
    perform public.create_signature_request(
      (select id from public.organizations where slug = 'pactora-test-org'),
      current_setting('pactora.test.sign_document_id')::uuid,
      current_setting('pactora.test.sign_version_id')::uuid,
      jsonb_build_array(
        jsonb_build_object(
          'signer_type', 'internal', 'display_name', 'Owner',
          'email', 'owner@example.test',
          'user_id', '10000000-0000-4000-8000-000000000001',
          'signing_order', 1
        ),
        jsonb_build_object(
          'signer_type', 'internal', 'display_name', 'Viewer',
          'email', 'viewer@example.test',
          'user_id', '20000000-0000-4000-8000-000000000002',
          'signing_order', 1
        )
      ),
      now() + interval '7 days'
    );
    raise exception 'Duplicate signer order unexpectedly succeeded';
  exception when unique_violation then null;
  end;
end;
$test$;

-- A version without a registered SHA-256 digest cannot be signed.
select gen_random_uuid() as unsigned_version_id \gset
select set_config('pactora.test.unsigned_version_id', :'unsigned_version_id', false);
insert into storage.objects (bucket_id, name)
values (
  'pactora-private-documents',
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'sign_document_id' || '/' || :'unsigned_version_id' || '/unsigned.pdf'
);
insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  :'unsigned_version_id',
  :'sign_document_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  2,
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'sign_document_id' || '/' || :'unsigned_version_id' || '/unsigned.pdf',
  'unsigned.pdf', 'application/pdf', 512, null, auth.uid()
);
do $test$
begin
  begin
    perform public.create_signature_request(
      (select id from public.organizations where slug = 'pactora-test-org'),
      current_setting('pactora.test.sign_document_id')::uuid,
      current_setting('pactora.test.unsigned_version_id')::uuid,
      jsonb_build_array(jsonb_build_object(
        'signer_type', 'internal', 'display_name', 'Owner',
        'email', 'owner@example.test',
        'user_id', '10000000-0000-4000-8000-000000000001',
        'signing_order', 1
      )),
      now() + interval '7 days'
    );
    raise exception 'A document version without SHA-256 was unexpectedly accepted';
  exception when check_violation then null;
  end;
end;
$test$;

-- Prepare a document in a second organization as that organization's owner.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select gen_random_uuid() as foreign_document_id \gset
select gen_random_uuid() as foreign_version_id \gset
select set_config('pactora.test.foreign_document_id', :'foreign_document_id', false);
select set_config('pactora.test.foreign_version_id', :'foreign_version_id', false);
insert into public.documents (id, organization_id, title, document_type, created_by)
values (
  :'foreign_document_id',
  (select id from public.organizations where slug = 'second-test-org'),
  'Document d’une autre organisation',
  'contract',
  auth.uid()
);
insert into storage.objects (bucket_id, name)
values (
  'pactora-private-documents',
  (select id::text from public.organizations where slug = 'second-test-org')
    || '/' || :'foreign_document_id' || '/' || :'foreign_version_id' || '/foreign.pdf'
);
insert into public.document_versions (
  id, document_id, organization_id, version_number, storage_path,
  original_filename, mime_type, byte_size, checksum_sha256, created_by
) values (
  :'foreign_version_id',
  :'foreign_document_id',
  (select id from public.organizations where slug = 'second-test-org'),
  1,
  (select id::text from public.organizations where slug = 'second-test-org')
    || '/' || :'foreign_document_id' || '/' || :'foreign_version_id' || '/foreign.pdf',
  'foreign.pdf', 'application/pdf', 1024,
  encode(public.digest('foreign-organization-document', 'sha256'), 'hex'),
  auth.uid()
);

-- A manager cannot nominate a member who belongs only to another organization.
do $test$
begin
  begin
    perform public.create_signature_request(
      (select id from public.organizations where slug = 'second-test-org'),
      current_setting('pactora.test.foreign_document_id')::uuid,
      current_setting('pactora.test.foreign_version_id')::uuid,
      jsonb_build_array(jsonb_build_object(
        'signer_type', 'internal', 'display_name', 'Owner from another org',
        'email', 'owner@example.test',
        'user_id', '10000000-0000-4000-8000-000000000001',
        'signing_order', 1
      )),
      now() + interval '7 days'
    );
    raise exception 'Cross-organization internal signer unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A document/version from another organization cannot be rebound to this tenant.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
do $test$
begin
  begin
    perform public.create_signature_request(
      (select id from public.organizations where slug = 'pactora-test-org'),
      current_setting('pactora.test.foreign_document_id')::uuid,
      current_setting('pactora.test.foreign_version_id')::uuid,
      jsonb_build_array(jsonb_build_object(
        'signer_type', 'internal', 'display_name', 'Owner',
        'email', 'owner@example.test',
        'user_id', '10000000-0000-4000-8000-000000000001',
        'signing_order', 1
      )),
      now() + interval '7 days'
    );
    raise exception 'Cross-organization document binding unexpectedly succeeded';
  exception when check_violation then null;
  end;
end;
$test$;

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


-- External invitation lifecycle: public bearer-token redemption, ordered signing,
-- explicit consent, typed-name confirmation, completion and replay rejection.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_signature_request(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'sign_document_id',
  :'sign_version_id',
  jsonb_build_array(
    jsonb_build_object(
      'signer_type','external','display_name','Premier signataire',
      'email','first.signer@example.test','signing_order',1,
      'invitation_token_hash',encode(public.digest('external-signing-token-for-ci-2026','sha256'),'hex')
    ),
    jsonb_build_object(
      'signer_type','external','display_name','Deuxième signataire',
      'email','second.signer@example.test','signing_order',2,
      'invitation_token_hash',encode(public.digest('second-external-token-for-ci-2026','sha256'),'hex')
    )
  ),
  now() + interval '7 days'
) as lifecycle_request_id \gset
select set_config('pactora.test.lifecycle_request_id', :'lifecycle_request_id', false);

reset role;
set role anon;

-- Opening an invitation records a view event without exposing document storage paths.
select 1 / case when (
  public.respond_to_signature_invitation(
    'second-external-token-for-ci-2026','view',null,false
  ) ->> 'can_sign_now'
) = 'false' then 1 else 0 end;
-- A later signer cannot sign before earlier signers.
do $test$
begin
  begin
    perform public.respond_to_signature_invitation(
      'second-external-token-for-ci-2026','sign','Deuxième signataire',true
    );
    raise exception 'Out-of-order signature unexpectedly succeeded';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

-- A typed name without affirmative consent is not a signature.
do $test$
begin
  begin
    perform public.respond_to_signature_invitation(
      'external-signing-token-for-ci-2026','sign','Premier signataire',false
    );
    raise exception 'Signature without explicit consent unexpectedly succeeded';
  exception when invalid_parameter_value then null;
  end;
end;
$test$;

select 1 / case when (
  public.respond_to_signature_invitation(
    'external-signing-token-for-ci-2026','view',null,false
  ) ->> 'can_sign_now'
) = 'true' then 1 else 0 end;
select public.respond_to_signature_invitation(
  'external-signing-token-for-ci-2026','sign','Premier signataire',true
);
select public.respond_to_signature_invitation(
  'second-external-token-for-ci-2026','sign','Deuxième signataire',true
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 1
  and min(status) = 'completed'
  and bool_and(completed_at is not null)
  then 1 else 0 end
from public.signature_requests
where id = current_setting('pactora.test.lifecycle_request_id')::uuid;

select 1 / case when count(*) = 2 then 1 else 0 end
from public.signature_events
where signature_request_id = current_setting('pactora.test.lifecycle_request_id')::uuid
  and event_type = 'signature_invitation.viewed';

select 1 / case when count(*) = 2
  and count(*) filter (where status = 'signed' and consented_at is not null
    and consent_version = 'pactora-sign-consent-v1'
    and typed_signature_name = display_name) = 2
  then 1 else 0 end
from public.signature_signers
where signature_request_id = current_setting('pactora.test.lifecycle_request_id')::uuid;

-- The bearer token is single-use after the signer has completed their action.
reset role;
set role anon;
do $test$
begin
  begin
    perform public.respond_to_signature_invitation(
      'external-signing-token-for-ci-2026','sign','Premier signataire',true
    );
    raise exception 'A completed invitation token was unexpectedly reusable';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

reset role;

-- Declining an invitation is an explicit terminal decision for the request.
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select public.create_signature_request(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'sign_document_id',
  :'sign_version_id',
  jsonb_build_array(jsonb_build_object(
    'signer_type','external','display_name','Destinataire refusant',
    'email','declining.signer@example.test','signing_order',1,
    'invitation_token_hash',encode(public.digest('external-decline-token-ci-2026-xyz','sha256'),'hex')
  )),
  now() + interval '7 days'
) as declined_request_id \gset
select set_config('pactora.test.declined_request_id', :'declined_request_id', false);

reset role;
set role anon;
select public.respond_to_signature_invitation(
  'external-decline-token-ci-2026-xyz','decline','Destinataire refusant',false
);

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 1 and min(status) = 'declined'
  then 1 else 0 end
from public.signature_requests
where id = current_setting('pactora.test.declined_request_id')::uuid;
select 1 / case when count(*) = 1 and min(status) = 'declined'
  then 1 else 0 end
from public.signature_signers
where signature_request_id = current_setting('pactora.test.declined_request_id')::uuid;


-- Email delivery evidence is append-only and cannot downgrade a provider-accepted send.
select public.record_signature_invitation_delivery(
  current_setting('pactora.test.declined_request_id')::uuid,
  (select id from public.signature_signers
   where signature_request_id = current_setting('pactora.test.declined_request_id')::uuid
   limit 1),
  'sent','resend_message_decline_001',null
);
select 1 / case when count(*) = 1
  and min(invitation_email_status) = 'sent'
  and bool_and(invitation_email_sent_at is not null)
  and min(invitation_email_provider_id) = 'resend_message_decline_001'
  then 1 else 0 end
from public.signature_signers
where signature_request_id = current_setting('pactora.test.declined_request_id')::uuid;

select public.record_signature_invitation_delivery(
  current_setting('pactora.test.declined_request_id')::uuid,
  (select id from public.signature_signers
   where signature_request_id = current_setting('pactora.test.declined_request_id')::uuid
   limit 1),
  'failed',null,'http_429'
);
select 1 / case when count(*) = 1
  and min(invitation_email_status) = 'sent'
  and count(*) filter (where event_type = 'signature_invitation.email_sent') = 1
  and count(*) filter (where event_type = 'signature_invitation.email_failed') = 0
  then 1 else 0 end
from public.signature_signers s
join public.signature_events e on e.signer_id = s.id
where s.signature_request_id = current_setting('pactora.test.declined_request_id')::uuid;

-- A transient provider failure is stored as a safe code, without storing a raw token or response body.
select public.record_signature_invitation_delivery(
  current_setting('pactora.test.lifecycle_request_id')::uuid,
  (select id from public.signature_signers
   where signature_request_id = current_setting('pactora.test.lifecycle_request_id')::uuid
   order by signing_order limit 1),
  'failed',null,'http_429'
);
select 1 / case when count(*) = 1
  and min(invitation_email_status) = 'failed'
  and min(invitation_email_error_code) = 'http_429'
  and bool_and(invitation_email_sent_at is null)
  then 1 else 0 end
from public.signature_signers
where signature_request_id = current_setting('pactora.test.lifecycle_request_id')::uuid
  and signing_order = 1;
