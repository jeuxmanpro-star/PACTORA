-- Pactora Sign: a signer must be able to inspect the exact frozen PDF before signing.
-- The preview lookup is service-role-only; storage paths never cross the server boundary.

create or replace function public.get_public_signature_preview(provided_token text)
returns table (
  envelope_id uuid,
  participant_id uuid,
  storage_path text,
  original_filename text,
  mime_type text,
  byte_size bigint,
  checksum_sha256 text
)
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  token_digest text;
  participant public.signature_participants%rowtype;
  envelope public.signature_envelopes%rowtype;
  version public.document_versions%rowtype;
begin
  if provided_token is null or char_length(provided_token)<32 or char_length(provided_token)>200 then return; end if;
  token_digest:=encode(digest(provided_token,'sha256'),'hex');
  select * into participant
  from public.signature_participants p
  where p.token_hash=token_digest
  for update;
  if not found or participant.status not in ('pending','viewed') then return; end if;

  select * into envelope
  from public.signature_envelopes e
  where e.id=participant.envelope_id
  for update;
  if not found or envelope.status not in ('sent','in_progress') or envelope.expires_at<=now() then return; end if;
  if envelope.signing_order='sequential' and participant.signing_order<>(
    select min(p.signing_order) from public.signature_participants p
    where p.envelope_id=envelope.id and p.status<>'signed'
  ) then return; end if;

  select * into version
  from public.document_versions v
  where v.id=envelope.document_version_id
    and v.document_id=envelope.document_id
    and v.organization_id=envelope.organization_id;
  if not found or version.mime_type<>'application/pdf' then return; end if;

  if participant.status='pending' then
    update public.signature_participants
      set status='viewed', viewed_at=now()
      where id=participant.id;
    insert into public.signature_events(envelope_id,participant_id,event_type,metadata)
      values(envelope.id,participant.id,'viewed',jsonb_build_object(
        'document_version_id',version.id,
        'checksum_sha256',version.checksum_sha256
      ));
  end if;

  return query select envelope.id,participant.id,version.storage_path,
    version.original_filename,version.mime_type,version.byte_size,version.checksum_sha256;
end;
$$;

revoke all on function public.get_public_signature_preview(text) from public,anon,authenticated;
grant execute on function public.get_public_signature_preview(text) to service_role;

-- A signature is rejected unless the server has recorded a successful preview lookup.
create or replace function public.record_public_signature(provided_token text,provided_name text,provided_consent text)
returns uuid
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
declare
  token_digest text;
  participant public.signature_participants%rowtype;
  envelope public.signature_envelopes%rowtype;
  remaining integer;
begin
  if provided_token is null or char_length(provided_token)<32 or char_length(provided_token)>200 then
    raise exception 'Invalid signing token' using errcode='22023';
  end if;
  if provided_name is null or char_length(trim(provided_name)) not between 1 and 160 then
    raise exception 'Signer name is required' using errcode='22023';
  end if;
  if provided_consent is null or char_length(trim(provided_consent)) not between 20 and 1000 then
    raise exception 'Explicit consent is required' using errcode='22023';
  end if;
  token_digest:=encode(digest(provided_token,'sha256'),'hex');
  select * into participant from public.signature_participants
    where token_hash=token_digest for update;
  if not found or participant.status<>'viewed' or participant.viewed_at is null then
    raise exception 'The frozen document must be previewed before signing' using errcode='42501';
  end if;
  select * into envelope from public.signature_envelopes
    where id=participant.envelope_id for update;
  if envelope.status not in ('sent','in_progress') or envelope.expires_at<=now() then
    raise exception 'Signing request expired or closed' using errcode='23514';
  end if;
  if envelope.signing_order='sequential' and participant.signing_order<>(
    select min(p.signing_order) from public.signature_participants p
    where p.envelope_id=envelope.id and p.status<>'signed'
  ) then
    raise exception 'Previous signers must complete first' using errcode='23514';
  end if;

  update public.signature_participants
    set status='signed',signed_at=now(),signed_name=trim(provided_name),
        consent_text=trim(provided_consent),signature_method='typed_name_and_explicit_consent'
    where id=participant.id;
  insert into public.signature_events(envelope_id,participant_id,event_type,metadata)
    values(envelope.id,participant.id,'signed',jsonb_build_object(
      'signer_name',trim(provided_name),'method','typed_name_and_explicit_consent',
      'document_version_id',envelope.document_version_id
    ));
  select count(*) into remaining from public.signature_participants
    where envelope_id=envelope.id and status<>'signed';
  if remaining=0 then
    update public.signature_envelopes set status='completed',completed_at=now() where id=envelope.id;
  else
    update public.signature_envelopes set status='in_progress' where id=envelope.id;
  end if;
  return envelope.id;
end;
$$;

revoke all on function public.record_public_signature(text,text,text) from public;
grant execute on function public.record_public_signature(text,text,text) to anon,authenticated;

comment on function public.get_public_signature_preview(text) is
  'Service-role-only, token-scoped preview authorization. Records first view and returns only the frozen PDF object locator to trusted server code.';
