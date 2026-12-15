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

-- Public invitation resolution returns signer/document metadata but never a Storage path.
select 1 / case when
  invitation->>'document_title' = 'Contrat à signer — intégration'
  and not (invitation ? 'document_storage_path')
  and not (invitation ? 'document_mime_type')
  then 1 else 0 end
from (
  select public.open_signature_invitation('second-external-token-for-ci-2026') as invitation
) resolved;
-- The anonymous role can invoke the narrowly scoped RPC but cannot read the audit table.
reset role;
select 1 / case when count(*) = 1 then 1 else 0 end
from public.signature_events
where signature_request_id = current_setting('pactora.test.lifecycle_request_id')::uuid
  and event_type = 'signature_invitation.viewed';
set role anon;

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

select public.respond_to_signature_invitation(
  'external-signing-token-for-ci-2026','view',null,false
);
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


-- Private signature/stamp asset library: tenant metadata and Storage access
-- must both be scoped to an active organization manager.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select gen_random_uuid() as signature_asset_id \gset
select set_config('pactora.test.signature_asset_id', :'signature_asset_id', false);
select (select id from public.organizations where slug = 'pactora-test-org') as signature_asset_org_id \gset
select set_config('pactora.test.signature_asset_org_id', :'signature_asset_org_id', false);

insert into public.signature_assets (
  id, organization_id, created_by, asset_type, label, storage_path,
  mime_type, byte_size, checksum_sha256, image_width, image_height, status
) values (
  :'signature_asset_id',
  :'signature_asset_org_id',
  auth.uid(),
  'signature',
  'Signature du test',
  :'signature_asset_org_id' || '/' || :'signature_asset_id' || '/' || :'signature_asset_id' || '.png',
  'image/png',
  256,
  encode(public.digest('test-signature-png-bytes', 'sha256'), 'hex'),
  1200,
  420,
  'upload_pending'
);

insert into storage.objects (bucket_id, name)
values (
  'pactora-signature-assets',
  :'signature_asset_org_id' || '/' || :'signature_asset_id' || '/' || :'signature_asset_id' || '.png'
);

update public.signature_assets
set status = 'ready'
where id = :'signature_asset_id'
  and organization_id = :'signature_asset_org_id';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.signature_assets
where id = :'signature_asset_id'
  and status = 'ready'
  and checksum_sha256 = encode(public.digest('test-signature-png-bytes', 'sha256'), 'hex');

select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-signature-assets'
  and name = :'signature_asset_org_id' || '/' || :'signature_asset_id' || '/' || :'signature_asset_id' || '.png';

-- Authenticated users cannot delete private signature objects (RLS filters the row).
do $test$
begin
  begin
    delete from storage.objects
    where bucket_id = 'pactora-signature-assets'
      and name = current_setting('pactora.test.signature_asset_org_id') || '/'
        || current_setting('pactora.test.signature_asset_id') || '/'
        || current_setting('pactora.test.signature_asset_id') || '.png';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-signature-assets'
  and name = current_setting('pactora.test.signature_asset_org_id') || '/'
    || current_setting('pactora.test.signature_asset_id') || '/'
    || current_setting('pactora.test.signature_asset_id') || '.png';

-- Archiving is non-destructive but immediately removes the asset from Storage reads.
update public.signature_assets
set status = 'archived', archived_at = now()
where id = :'signature_asset_id'
  and organization_id = :'signature_asset_org_id';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.signature_assets
where id = :'signature_asset_id'
  and status = 'archived'
  and archived_at is not null;

select 1 / case when count(*) = 0 then 1 else 0 end
from public.signature_assets
where id = :'signature_asset_id'
  and status = 'ready';

select 1 / case when count(*) = 0 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-signature-assets'
  and name = :'signature_asset_org_id' || '/' || :'signature_asset_id' || '/' || :'signature_asset_id' || '.png';


-- Manager cancellation atomically revokes every outstanding external invitation.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_signature_request(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'sign_document_id',
  :'sign_version_id',
  jsonb_build_array(jsonb_build_object(
    'signer_type','external',
    'display_name','Signataire à révoquer',
    'email','cancelled.signer@example.test',
    'signing_order',1,
    'invitation_token_hash',encode(public.digest('cancel-this-signature-token-ci','sha256'),'hex')
  )),
  now() + interval '7 days'
) as cancellable_request_id \gset
select set_config('pactora.test.cancellable_request_id', :'cancellable_request_id', false);

select public.cancel_signature_request(
  current_setting('pactora.test.cancellable_request_id')::uuid
);

select 1 / case when count(*) = 1 and min(status) = 'cancelled'
  and bool_and(completed_at is null) then 1 else 0 end
from public.signature_requests
where id = current_setting('pactora.test.cancellable_request_id')::uuid;

select 1 / case when count(*) = 1 and min(status) = 'revoked'
  then 1 else 0 end
from public.signature_signers
where signature_request_id = current_setting('pactora.test.cancellable_request_id')::uuid;

select 1 / case when count(*) = 1 then 1 else 0 end
from public.signature_events
where signature_request_id = current_setting('pactora.test.cancellable_request_id')::uuid
  and event_type = 'signature_request.cancelled';

reset role;
set role anon;
do $test$
begin
  begin
    perform public.open_signature_invitation('cancel-this-signature-token-ci');
    raise exception 'A cancelled invitation unexpectedly remained readable';
  exception when object_not_in_prerequisite_state then null;
  end;

  begin
    perform public.respond_to_signature_invitation(
      'cancel-this-signature-token-ci','sign','Signataire à révoquer',true
    );
    raise exception 'A cancelled invitation unexpectedly remained actionable';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;


-- Scheduled expiry marks stale requests and revokes their invitation links.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_signature_request(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'sign_document_id',
  :'sign_version_id',
  jsonb_build_array(jsonb_build_object(
    'signer_type','external',
    'display_name','Signataire expiré',
    'email','expired.signer@example.test',
    'signing_order',1,
    'invitation_token_hash',encode(public.digest('expire-this-signature-token-ci','sha256'),'hex')
  )),
  now() + interval '7 days'
) as expiring_request_id \\gset
select set_config('pactora.test.expiring_request_id', :'expiring_request_id', false);

reset role;
set role service_role;
select set_config('request.jwt.claims', '{"role":"service_role"}', false);
select public.expire_signature_requests(now() + interval '8 days', 100);

select 1 / case when count(*) = 1 and min(status) = 'expired'
  and bool_and(completed_at is null) then 1 else 0 end
from public.signature_requests
where id = current_setting('pactora.test.expiring_request_id')::uuid;

select 1 / case when count(*) = 1 and min(status) = 'revoked'
  then 1 else 0 end
from public.signature_signers
where signature_request_id = current_setting('pactora.test.expiring_request_id')::uuid;

select 1 / case when count(*) = 1 then 1 else 0 end
from public.signature_events
where signature_request_id = current_setting('pactora.test.expiring_request_id')::uuid
  and event_type = 'signature_request.expired';

reset role;
set role anon;
do $test$
begin
  begin
    perform public.open_signature_invitation('expire-this-signature-token-ci');
    raise exception 'An expired invitation unexpectedly remained readable';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

reset role;

