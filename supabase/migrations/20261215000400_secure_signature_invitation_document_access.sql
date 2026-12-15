-- Securely resolve a bearer invitation to the exact immutable document version.
-- The public token is verified by digest; the private Storage object is never made public.

create or replace function public.open_signature_invitation(raw_invitation_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  token_digest text;
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  document_row public.documents%rowtype;
  version_row public.document_versions%rowtype;
begin
  if raw_invitation_token is null
     or char_length(raw_invitation_token) < 32
     or char_length(raw_invitation_token) > 256
     or raw_invitation_token !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid invitation token' using errcode = '22023';
  end if;

  token_digest := encode(public.digest(raw_invitation_token, 'sha256'), 'hex');
  select s.* into signer_row
  from public.signature_signers s
  where s.invitation_token_hash = token_digest
    and s.signer_type = 'external'
  for update;

  if not found then
    raise exception 'Invitation is invalid or unavailable' using errcode = 'P0002';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = signer_row.signature_request_id
    and r.organization_id = signer_row.organization_id
  for share;

  if request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;

  select d.* into document_row
  from public.documents d
  where d.id = request_row.document_id
    and d.organization_id = request_row.organization_id
    and d.status = 'active'
    and d.archived_at is null;
  if not found then
    raise exception 'The signed document is no longer available' using errcode = 'P0002';
  end if;

  select v.* into version_row
  from public.document_versions v
  where v.id = request_row.document_version_id
    and v.document_id = request_row.document_id
    and v.organization_id = request_row.organization_id
    and v.checksum_sha256 = request_row.document_sha256;
  if not found then
    raise exception 'The immutable document version could not be verified' using errcode = '23514';
  end if;

  if signer_row.status = 'pending' then
    update public.signature_signers set status = 'viewed' where id = signer_row.id;
    insert into public.signature_events(
      organization_id, signature_request_id, signer_id, event_type, metadata
    ) values (
      signer_row.organization_id, signer_row.signature_request_id, signer_row.id,
      'signature_invitation.viewed', jsonb_build_object('channel','public_invitation_document')
    );
  end if;

  return jsonb_build_object(
    'document_title', document_row.title,
    'document_sha256', version_row.checksum_sha256,
    'signer_display_name', signer_row.display_name,
    'signer_email', signer_row.email,
    'signer_status', case when signer_row.status = 'pending' then 'viewed' else signer_row.status end,
    'request_expires_at', request_row.expires_at
  );
end;
$$;

revoke all on function public.open_signature_invitation(text) from public;
grant execute on function public.open_signature_invitation(text) to anon, authenticated;


-- Storage coordinates are returned only to the server-side service role.
-- Public invitation resolution above deliberately exposes metadata, never bucket paths.
create or replace function public.get_signature_invitation_document(raw_invitation_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  token_digest text;
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  version_row public.document_versions%rowtype;
begin
  if raw_invitation_token is null
     or char_length(raw_invitation_token) < 32
     or char_length(raw_invitation_token) > 256
     or raw_invitation_token !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid invitation token' using errcode = '22023';
  end if;

  token_digest := encode(public.digest(raw_invitation_token, 'sha256'), 'hex');
  select s.* into signer_row
  from public.signature_signers s
  where s.invitation_token_hash = token_digest
    and s.signer_type = 'external'
  for share;

  if not found then
    raise exception 'Invitation is invalid or unavailable' using errcode = 'P0002';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = signer_row.signature_request_id
    and r.organization_id = signer_row.organization_id;

  if request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;

  select v.* into version_row
  from public.document_versions v
  where v.id = request_row.document_version_id
    and v.document_id = request_row.document_id
    and v.organization_id = request_row.organization_id
    and v.checksum_sha256 = request_row.document_sha256;

  if not found then
    raise exception 'The immutable document version could not be verified' using errcode = '23514';
  end if;

  return jsonb_build_object(
    'document_storage_path', version_row.storage_path,
    'document_mime_type', version_row.mime_type,
    'document_filename', version_row.original_filename,
    'document_sha256', version_row.checksum_sha256
  );
end;
$$;

revoke all on function public.get_signature_invitation_document(text) from public, anon, authenticated;
grant execute on function public.get_signature_invitation_document(text) to service_role;
