-- PACTORA SIGN: preserve a drawn signature image and allow a distinct final signed PDF artifact.
alter table public.signature_participants
  add column if not exists signature_image_path text,
  add column if not exists signature_image_sha256 text;

alter table public.signature_participants
  add constraint signature_participants_signature_image_pair
  check (
    (signature_image_path is null and signature_image_sha256 is null)
    or (
      status='signed'
      and signature_image_path is not null
      and signature_image_sha256 ~ '^[a-f0-9]{64}$'
      and signature_image_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/signatures/[0-9a-f-]{36}\.png$'
    )
  );

create or replace function public.record_public_signature_with_image(
  provided_token text,
  provided_name text,
  provided_signature_consent text,
  provided_signature_image_path text,
  provided_signature_image_sha256 text,
  provided_location_consent text default null,
  provided_latitude numeric default null,
  provided_longitude numeric default null,
  provided_accuracy_meters numeric default null,
  provided_captured_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  token_digest text;
  participant public.signature_participants%rowtype;
  envelope public.signature_envelopes%rowtype;
  result_envelope_id uuid;
  expected_path text;
begin
  if provided_token is null or char_length(provided_token)<>43 then
    raise exception 'Invalid signing token' using errcode='22023';
  end if;
  if provided_signature_image_sha256 is null
    or provided_signature_image_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid signature image digest' using errcode='22023';
  end if;

  token_digest:=encode(digest(provided_token,'sha256'),'hex');
  select * into participant
  from public.signature_participants
  where token_hash=token_digest
  for update;
  if not found then raise exception 'Signing request unavailable' using errcode='42501'; end if;

  select * into envelope
  from public.signature_envelopes
  where id=participant.envelope_id
  for update;
  if not found then raise exception 'Signing request unavailable' using errcode='42501'; end if;

  expected_path:=envelope.organization_id::text||'/'||envelope.id::text||'/signatures/'||participant.id::text||'.png';
  if provided_signature_image_path is distinct from expected_path then
    raise exception 'Invalid signature image location' using errcode='22023';
  end if;

  result_envelope_id:=public.record_public_signature_with_optional_location(
    provided_token,
    provided_name,
    provided_signature_consent,
    provided_location_consent,
    provided_latitude,
    provided_longitude,
    provided_accuracy_meters,
    provided_captured_at
  );

  update public.signature_participants
  set signature_image_path=provided_signature_image_path,
      signature_image_sha256=provided_signature_image_sha256,
      signature_method='drawn_signature_png'
  where id=participant.id and envelope_id=envelope.id and organization_id=envelope.organization_id
    and status='signed';

  if not found then raise exception 'Signature image evidence could not be attached' using errcode='23514'; end if;
  insert into public.signature_events(envelope_id,participant_id,event_type,metadata)
  values(envelope.id,participant.id,'signature_image_attached',jsonb_build_object(
    'sha256',provided_signature_image_sha256,
    'mime_type','image/png'
  ));
  return result_envelope_id;
end;
$$;

revoke all on function public.record_public_signature_with_image(
  text,text,text,text,text,text,numeric,numeric,numeric,timestamptz
) from public;
grant execute on function public.record_public_signature_with_image(
  text,text,text,text,text,text,numeric,numeric,numeric,timestamptz
) to anon,authenticated;

-- A completed envelope can retain both its evidence certificate and its final PDF.
alter table public.signature_artifacts
  drop constraint if exists signature_artifacts_artifact_type_check,
  drop constraint if exists signature_artifacts_path_shape;
alter table public.signature_artifacts
  add constraint signature_artifacts_artifact_type_check
    check (artifact_type in ('evidence_certificate','signed_document')),
  add constraint signature_artifacts_path_shape
    check (storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/(evidence-certificate|signed-document)-[0-9a-f-]{36}\.pdf$');

alter table public.signature_events drop constraint if exists signature_events_type;
alter table public.signature_events add constraint signature_events_type
  check(event_type in (
    'created','sent','viewed','signed','declined','revoked','expired',
    'certificate_generated','location_captured','delegated',
    'signature_image_attached','signed_document_generated'
  ));

create or replace function public.record_signature_certificate_event()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
begin
  insert into public.signature_events(envelope_id,event_type,actor_user_id,metadata)
  values(
    new.envelope_id,
    case when new.artifact_type='signed_document'
      then 'signed_document_generated'
      else 'certificate_generated'
    end,
    new.generated_by,
    jsonb_build_object(
      'artifact_id',new.id,
      'artifact_type',new.artifact_type,
      'checksum_sha256',new.checksum_sha256,
      'source_checksum_sha256',new.source_checksum_sha256
    )
  );
  return new;
end;
$$;
