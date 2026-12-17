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

-- Prepare required signature fields before the sequential invitation lifecycle begins.
select gen_random_uuid() as lifecycle_signature_asset_id \gset
select (select id from public.organizations where slug = 'pactora-test-org') as lifecycle_signature_org_id \gset
insert into public.signature_assets (
  id, organization_id, created_by, asset_type, label, storage_path,
  mime_type, byte_size, checksum_sha256, image_width, image_height, status
) values (
  :'lifecycle_signature_asset_id',
  :'lifecycle_signature_org_id',
  auth.uid(),
  'signature',
  'Signature séquentielle',
  :'lifecycle_signature_org_id' || '/' || :'lifecycle_signature_asset_id' || '/' || :'lifecycle_signature_asset_id' || '.png',
  'image/png', 256, encode(public.digest('lifecycle-signature-asset', 'sha256'), 'hex'),
  1200, 420, 'upload_pending'
);
insert into storage.objects (bucket_id, name)
values (
  'pactora-signature-assets',
  :'lifecycle_signature_org_id' || '/' || :'lifecycle_signature_asset_id' || '/' || :'lifecycle_signature_asset_id' || '.png'
);
update public.signature_assets set status = 'ready'
where id = :'lifecycle_signature_asset_id';
select id as lifecycle_first_signer_id from public.signature_signers
where signature_request_id = :'lifecycle_request_id' and email = 'first.signer@example.test' \gset
select id as lifecycle_second_signer_id from public.signature_signers
where signature_request_id = :'lifecycle_request_id' and email = 'second.signer@example.test' \gset
select public.replace_signature_placements(
  :'lifecycle_request_id',
  jsonb_build_array(
    jsonb_build_object(
      'signer_id', :'lifecycle_first_signer_id',
      'asset_id', :'lifecycle_signature_asset_id',
      'kind', 'signature', 'page_number', 1,
      'x', 0.12, 'y', 0.70, 'width', 0.30, 'height', 0.10,
      'rotation_degrees', 0, 'required', true
    ),
    jsonb_build_object(
      'signer_id', :'lifecycle_second_signer_id',
      'asset_id', :'lifecycle_signature_asset_id',
      'kind', 'signature', 'page_number', 1,
      'x', 0.55, 'y', 0.70, 'width', 0.30, 'height', 0.10,
      'rotation_degrees', 0, 'required', true
    )
  )
);

-- Archiving an asset after placement is non-destructive for the request that references it.
update public.signature_assets
set status = 'archived', archived_at = now()
where id = :'lifecycle_signature_asset_id';

reset role;
set role anon;

-- Public invitation resolution returns signer/document metadata but never a Storage path.
select 1 / case when
  invitation->>'document_title' = 'Contrat à signer — intégration'
  and invitation->>'placements_ready' = 'true'
  and invitation->>'can_sign_now' = 'false'
  and (invitation->>'waiting_for_signers_count')::integer = 1
  and not (invitation ? 'document_storage_path')
  and not (invitation ? 'document_mime_type')
  and not (invitation ? 'signer_email')
  then 1 else 0 end
from (
  select public.open_signature_invitation('second-external-token-for-ci-2026') as invitation
) resolved;
-- A later signer is not marked as having viewed the actionable document before prior signers complete.
reset role;
select 1 / case when count(*) = 0 then 1 else 0 end
from public.signature_events
where signature_request_id = current_setting('pactora.test.lifecycle_request_id')::uuid
  and event_type = 'signature_invitation.viewed';
set role anon;

-- A later signer cannot mark the invitation as viewed before earlier signers complete.
do $test$
begin
  begin
    perform public.respond_to_signature_invitation(
      'second-external-token-for-ci-2026','view',null,false
    );
    raise exception 'A later signer was marked viewed before earlier signers completed';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

reset role;
set role service_role;
do $test$
begin
  begin
    perform public.mark_signature_invitation_document_viewed('second-external-token-for-ci-2026');
    raise exception 'A later signer received document access before earlier signers completed';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;
reset role;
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

-- A signer cannot bypass the document-view step by calling the signing RPC directly.
do $test$
begin
  begin
    perform public.respond_to_signature_invitation(
      'external-signing-token-for-ci-2026','sign','Premier signataire',true
    );
    raise exception 'A signer signed without first opening the document';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

-- A public RPC cannot mark the invitation viewed without the verified private-document route.
do $test$
begin
  begin
    perform public.respond_to_signature_invitation(
      'external-signing-token-for-ci-2026','view',null,false
    );
    raise exception 'A direct public view RPC bypassed private PDF verification';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

reset role;
grant update on public.signature_signers to service_role;
set role service_role;
select public.get_signature_invitation_document('external-signing-token-for-ci-2026');
do $test$
begin
 begin
  update public.signature_signers set status='viewed'
  where invitation_token_hash=encode(public.digest('external-signing-token-for-ci-2026','sha256'),'hex');
  raise exception 'A direct service-role table update bypassed verified PDF access';
 exception when insufficient_privilege or object_not_in_prerequisite_state then null;
 end;
end;
$test$;
select public.mark_signature_invitation_document_viewed('external-signing-token-for-ci-2026');
reset role;
set role anon;
select public.respond_to_signature_invitation(
  'external-signing-token-for-ci-2026','sign','Premier signataire',true
);
select 1 / case when
  invitation->>'placements_ready' = 'true'
  and invitation->>'can_sign_now' = 'true'
  then 1 else 0 end
from (
  select public.open_signature_invitation('second-external-token-for-ci-2026') as invitation
) second_signer_turn;
reset role;
set role service_role;
select public.get_signature_invitation_document('second-external-token-for-ci-2026');
select public.mark_signature_invitation_document_viewed('second-external-token-for-ci-2026');
reset role;
set role anon;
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

reset role;


-- Persistent PDF placements: manager-only atomic replacement before any signer
-- opens the invitation; placements are frozen once the signing ceremony starts.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select id as placement_internal_signer_id
from public.signature_signers
where signature_request_id = :'created_signature_request_id'
  and email = 'viewer@example.test' \gset
select id as placement_external_signer_id
from public.signature_signers
where signature_request_id = :'created_signature_request_id'
  and email = 'client@example.test' \gset
select gen_random_uuid() as placement_signature_asset_id \gset
select gen_random_uuid() as placement_stamp_asset_id \gset
select set_config('pactora.test.placement_internal_signer_id', :'placement_internal_signer_id', false);
select set_config('pactora.test.placement_signature_asset_id', :'placement_signature_asset_id', false);
select set_config('pactora.test.placement_stamp_asset_id', :'placement_stamp_asset_id', false);

insert into public.signature_assets (
  id, organization_id, created_by, asset_type, label, storage_path,
  mime_type, byte_size, checksum_sha256, image_width, image_height, status
) values
(
  :'placement_signature_asset_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  auth.uid(), 'signature', 'Signature pour placement',
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'placement_signature_asset_id' || '/' || :'placement_signature_asset_id' || '.png',
  'image/png', 256, encode(public.digest('placement-signature-png', 'sha256'), 'hex'),
  1200, 420, 'upload_pending'
),
(
  :'placement_stamp_asset_id',
  (select id from public.organizations where slug = 'pactora-test-org'),
  auth.uid(), 'stamp', 'Tampon pour placement',
  (select id::text from public.organizations where slug = 'pactora-test-org')
    || '/' || :'placement_stamp_asset_id' || '/' || :'placement_stamp_asset_id' || '.png',
  'image/png', 256, encode(public.digest('placement-stamp-png', 'sha256'), 'hex'),
  800, 800, 'upload_pending'
);

insert into storage.objects (bucket_id, name)
select 'pactora-signature-assets', a.storage_path
from public.signature_assets a
where a.id in (:'placement_signature_asset_id', :'placement_stamp_asset_id');

update public.signature_assets
set status = 'ready'
where id in (:'placement_signature_asset_id', :'placement_stamp_asset_id');

select public.replace_signature_placements(
  :'created_signature_request_id',
  jsonb_build_array(
    jsonb_build_object(
      'signer_id', :'placement_internal_signer_id',
      'asset_id', :'placement_signature_asset_id',
      'kind', 'signature', 'page_number', 1,
      'x', 0.12, 'y', 0.72, 'width', 0.28, 'height', 0.08,
      'rotation_degrees', 0, 'required', true
    ),
    jsonb_build_object(
      'signer_id', :'placement_external_signer_id',
      'asset_id', :'placement_signature_asset_id',
      'kind', 'signature', 'page_number', 2,
      'x', 0.58, 'y', 0.70, 'width', 0.30, 'height', 0.10,
      'rotation_degrees', 4, 'required', true
    ),
    jsonb_build_object(
      'signer_id', :'placement_internal_signer_id',
      'asset_id', :'placement_stamp_asset_id',
      'kind', 'stamp', 'page_number', 2,
      'x', 0.70, 'y', 0.12, 'width', 0.18, 'height', 0.18,
      'rotation_degrees', 0, 'required', false
    )
  )
);

select 1 / case when count(*) = 3
  and count(*) filter (where placement_kind = 'signature' and required) = 2
  and count(*) filter (where placement_kind = 'stamp' and not required) = 1
  then 1 else 0 end
from public.signature_placements
where signature_request_id = :'created_signature_request_id';

select 1 / case when count(*) = 1 then 1 else 0 end
from public.audit_logs
where action = 'signature_placements.replaced'
  and entity_id = :'created_signature_request_id';

-- Invalid geometry and mismatched asset type must roll back the replacement.
do $test$
begin
  begin
    perform public.replace_signature_placements(
      current_setting('pactora.test.signature_request')::uuid,
      jsonb_build_array(jsonb_build_object(
        'signer_id', current_setting('pactora.test.signature_request')::uuid,
        'asset_id', current_setting('pactora.test.signature_asset_id')::uuid,
        'kind', 'signature', 'page_number', 1,
        'x', 0.9, 'y', 0.9, 'width', 0.3, 'height', 0.3,
        'rotation_degrees', 0, 'required', true
      ))
    );
    raise exception 'Out-of-page placement unexpectedly succeeded';
  exception when invalid_parameter_value then null;
  end;
end;
$test$;

do $test$
begin
  begin
    perform public.replace_signature_placements(
      current_setting('pactora.test.signature_request')::uuid,
      jsonb_build_array(jsonb_build_object(
        'signer_id', current_setting('pactora.test.placement_internal_signer_id')::uuid,
        'asset_id', current_setting('pactora.test.placement_signature_asset_id')::uuid,
        'kind', 'stamp', 'page_number', 1,
        'x', 0.1, 'y', 0.1, 'width', 0.2, 'height', 0.2,
        'rotation_degrees', 0, 'required', true
      ))
    );
    raise exception 'Mismatched asset kind unexpectedly succeeded';
  exception when foreign_key_violation then null;
  end;
end;
$test$;

select 1 / case when count(*) = 3 then 1 else 0 end
from public.signature_placements
where signature_request_id = :'created_signature_request_id';

-- Direct table writes are forbidden even for a manager; all writes go through the RPC.
do $test$
begin
  begin
    insert into public.signature_placements (
      organization_id, signature_request_id, signer_id, asset_id,
      placement_kind, page_number, x, y, width, height, rotation_degrees, required
    ) values (
      (select id from public.organizations where slug = 'pactora-test-org'),
      current_setting('pactora.test.signature_request')::uuid,
      current_setting('pactora.test.signature_request')::uuid,
      current_setting('pactora.test.signature_asset_id')::uuid,
      'signature', 1, 0.1, 0.1, 0.2, 0.1, 0, true
    );
    raise exception 'Direct placement insert unexpectedly succeeded';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A completed signing request can never have its PDF placement geometry changed.
do $test$
begin
  begin
    perform public.replace_signature_placements(
      current_setting('pactora.test.lifecycle_request_id')::uuid,
      jsonb_build_array(jsonb_build_object(
        'signer_id', current_setting('pactora.test.placement_internal_signer_id')::uuid,
        'asset_id', current_setting('pactora.test.placement_signature_asset_id')::uuid,
        'kind', 'signature', 'page_number', 1,
        'x', 0.1, 'y', 0.1, 'width', 0.2, 'height', 0.1,
        'rotation_degrees', 0, 'required', true
      ))
    );
    raise exception 'Completed request placements unexpectedly changed';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

-- A non-manager member cannot read placement records.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.signature_placements
where signature_request_id = :'created_signature_request_id';

reset role;


-- Final PDF artifact reservation, private Storage registration and immutable completion.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);

select public.create_signature_request(
  (select id from public.organizations where slug = 'pactora-test-org'),
  :'sign_document_id',
  :'sign_version_id',
  jsonb_build_array(jsonb_build_object(
    'signer_type', 'external',
    'display_name', 'Signataire final',
    'email', 'final.signer@example.test',
    'signing_order', 1,
    'invitation_token_hash', encode(public.digest('pactora-final-pdf-token-2026-0123456789', 'sha256'), 'hex')
  )),
  now() + interval '7 days'
) as final_pdf_request_id \gset
select set_config('pactora.test.final_pdf_request_id', :'final_pdf_request_id', false);

select id as final_pdf_signer_id
from public.signature_signers
where signature_request_id = :'final_pdf_request_id'
  and email = 'final.signer@example.test' \gset
select set_config('pactora.test.final_pdf_signer_id', :'final_pdf_signer_id', false);

-- No invitation may reveal or accept the source document before every signer has a required field.
reset role;
set role anon;
select 1 / case when
  invitation->>'placements_ready' = 'false'
  and invitation->>'can_sign_now' = 'false'
  and invitation->>'document_sha256' is null
  then 1 else 0 end
from (
  select public.open_signature_invitation('pactora-final-pdf-token-2026-0123456789') as invitation
) not_ready;
do $test$
begin
  begin
    perform public.respond_to_signature_invitation(
      'pactora-final-pdf-token-2026-0123456789','sign','Signataire final',true
    );
    raise exception 'A signer signed before required fields were configured';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

reset role;
set role service_role;
do $test$
begin
  begin
    perform public.get_signature_invitation_document('pactora-final-pdf-token-2026-0123456789');
    raise exception 'The source PDF was exposed before required fields were configured';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

do $test$
begin
  begin
    perform public.mark_signature_invitation_document_viewed('pactora-final-pdf-token-2026-0123456789');
    raise exception 'An invitation was marked viewed before required fields were configured';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.signature_events
where signature_request_id = :'final_pdf_request_id'
  and event_type = 'signature_invitation.viewed';



select public.replace_signature_placements(
  :'final_pdf_request_id',
  jsonb_build_array(jsonb_build_object(
    'signer_id', :'final_pdf_signer_id',
    'asset_id', :'placement_signature_asset_id',
    'kind', 'signature',
    'page_number', 1,
    'x', 0.15, 'y', 0.72, 'width', 0.32, 'height', 0.10,
    'rotation_degrees', 0, 'required', true
  ))
);

reset role;
set role anon;
select 1 / case when
  invitation->>'placements_ready' = 'true'
  and invitation->>'can_sign_now' = 'true'
  then 1 else 0 end
from (
  select public.open_signature_invitation('pactora-final-pdf-token-2026-0123456789') as invitation
) ready;
reset role;
set role service_role;
select 1 / case when
  public.get_signature_invitation_document('pactora-final-pdf-token-2026-0123456789')->>'document_storage_path' is not null
  then 1 else 0 end;
select public.mark_signature_invitation_document_viewed('pactora-final-pdf-token-2026-0123456789');
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '10000000-0000-4000-8000-000000000001', false);
select set_config('request.jwt.claims', '{"sub":"10000000-0000-4000-8000-000000000001","email":"owner@example.test"}', false);


select public.respond_to_signature_invitation(
  'pactora-final-pdf-token-2026-0123456789',
  'sign',
  'Signataire final',
  true
);

select finalization_id as final_pdf_finalization_id,
       storage_path as final_pdf_storage_path
from public.reserve_signature_pdf_finalization(
  :'final_pdf_request_id',
  encode(public.digest('immutable-document-snapshot', 'sha256'), 'hex')
) \gset
select set_config('pactora.test.final_pdf_finalization_id', :'final_pdf_finalization_id', false);
select set_config('pactora.test.final_pdf_storage_path', :'final_pdf_storage_path', false);

-- A second concurrent manager request cannot reuse an active reservation.
do $test$
begin
  begin
    perform * from public.reserve_signature_pdf_finalization(
      current_setting('pactora.test.final_pdf_request_id')::uuid,
      encode(public.digest('immutable-document-snapshot', 'sha256'), 'hex')
    );
    raise exception 'A concurrent final PDF reservation unexpectedly succeeded';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

-- Only the server/service role uploads objects to this private bucket.
reset role;
insert into storage.objects (bucket_id, name)
values (
  'pactora-finalized-signatures',
  current_setting('pactora.test.final_pdf_storage_path')
);

set role authenticated;
select public.complete_signature_pdf_finalization(
  current_setting('pactora.test.final_pdf_finalization_id')::uuid,
  encode(public.digest('final-pdf-bytes-for-ci', 'sha256'), 'hex'),
  encode(public.digest('embedded-evidence-for-ci', 'sha256'), 'hex'),
  2048,
  1,
  1
);

select 1 / case when count(*) = 1
  and min(status) = 'ready'
  and min(final_pdf_sha256) = encode(public.digest('final-pdf-bytes-for-ci', 'sha256'), 'hex')
  and min(evidence_sha256) = encode(public.digest('embedded-evidence-for-ci', 'sha256'), 'hex')
  and min(page_count) = 1
  and min(placed_graphic_count) = 1
  and bool_and(ready_at is not null)
  then 1 else 0 end
from public.signature_pdf_finalizations
where id = current_setting('pactora.test.final_pdf_finalization_id')::uuid;

select 1 / case when count(*) = 1 then 1 else 0 end
from storage.objects
where bucket_id = 'pactora-finalized-signatures'
  and name = current_setting('pactora.test.final_pdf_storage_path');

-- Finalization records are immutable to authenticated clients.
do $test$
begin
  begin
    update public.signature_pdf_finalizations
    set final_pdf_sha256 = encode(public.digest('tampered', 'sha256'), 'hex')
    where id = current_setting('pactora.test.final_pdf_finalization_id')::uuid;
    raise exception 'Finalized PDF evidence unexpectedly changed';
  exception when insufficient_privilege then null;
  end;

  begin
    delete from public.signature_pdf_finalizations
    where id = current_setting('pactora.test.final_pdf_finalization_id')::uuid;
    raise exception 'Finalized PDF evidence unexpectedly deleted';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- A second reservation cannot create another ready final PDF for the same request.
do $test$
begin
  begin
    perform * from public.reserve_signature_pdf_finalization(
      current_setting('pactora.test.final_pdf_request_id')::uuid,
      encode(public.digest('immutable-document-snapshot', 'sha256'), 'hex')
    );
    raise exception 'A duplicate finalized PDF was unexpectedly reserved';
  exception when object_not_in_prerequisite_state then null;
  end;
end;
$test$;

-- A regular member cannot enumerate finalized PDF records.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '20000000-0000-4000-8000-000000000002', false);
select set_config('request.jwt.claims', '{"sub":"20000000-0000-4000-8000-000000000002","email":"viewer@example.test"}', false);
select 1 / case when count(*) = 0 then 1 else 0 end
from public.signature_pdf_finalizations
where id = current_setting('pactora.test.final_pdf_finalization_id')::uuid;

reset role;
