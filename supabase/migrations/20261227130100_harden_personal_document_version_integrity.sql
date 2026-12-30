-- Make immutable personal version registration a server-only trust boundary.
-- The browser must never be able to submit its own checksum or version metadata.
revoke insert on public.personal_document_versions from anon, authenticated;

-- Replace the earlier authenticated RPC: it accepted a client-provided checksum,
-- which made the integrity ledger forgeable even though the function was SECURITY DEFINER.
drop function if exists public.register_personal_document_version(
  uuid, uuid, text, text, text, bigint, text
);

create or replace function public.register_personal_document_version(
  p_owner_user_id uuid,
  p_document_id uuid,
  p_version_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_mime_type text,
  p_byte_size bigint,
  p_checksum_sha256 text
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_owner uuid;
  v_status text;
  v_version_number integer;
begin
  if p_owner_user_id is null
     or p_document_id is null
     or p_version_id is null
     or p_storage_path is null
     or p_original_filename is null
     or p_mime_type is null
     or p_checksum_sha256 is null then
    raise exception 'Personal document version metadata is incomplete'
      using errcode = '22023';
  end if;

  if p_checksum_sha256 !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid SHA-256 checksum' using errcode = '22023';
  end if;

  -- Serialize concurrent registrations for one document before allocating a version.
  select owner_user_id, status
    into v_owner, v_status
    from public.personal_documents
    where id = p_document_id
    for update;

  if not found or v_owner is distinct from p_owner_user_id or v_status <> 'active' then
    raise exception 'Personal document unavailable' using errcode = '42501';
  end if;

  if p_storage_path <> p_owner_user_id::text || '/' || p_document_id::text || '/' ||
      p_version_id::text || '/' || p_original_filename then
    raise exception 'Invalid personal document storage path' using errcode = '23514';
  end if;

  if not exists (
    select 1
    from storage.objects o
    where o.bucket_id = 'pactora-personal-documents'
      and o.name = p_storage_path
  ) then
    raise exception 'Uploaded personal document object was not found'
      using errcode = 'P0002';
  end if;

  select coalesce(max(version_number), 0) + 1
    into v_version_number
    from public.personal_document_versions
    where document_id = p_document_id
      and owner_user_id = p_owner_user_id;

  insert into public.personal_document_versions(
    id, document_id, owner_user_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256
  ) values (
    p_version_id, p_document_id, p_owner_user_id, v_version_number, p_storage_path,
    p_original_filename, p_mime_type, p_byte_size, p_checksum_sha256
  );

  return v_version_number;
end;
$$;

revoke all on function public.register_personal_document_version(
  uuid, uuid, uuid, text, text, text, bigint, text
) from public, anon, authenticated;
grant execute on function public.register_personal_document_version(
  uuid, uuid, uuid, text, text, text, bigint, text
) to service_role;
