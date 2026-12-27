-- Restore an older DOCX by registering a byte-identical copy as a new immutable version.
create or replace function public.register_docx_document_restore_atomic(
  p_document_id uuid,
  p_organization_id uuid,
  p_source_version_id uuid,
  p_expected_latest_version_id uuid,
  p_version_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_byte_size bigint,
  p_checksum_sha256 text
)
returns table(version_number integer)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_role text;
  v_document public.documents%rowtype;
  v_source public.document_versions%rowtype;
  v_latest public.document_versions%rowtype;
  v_existing public.document_versions%rowtype;
  v_next_version integer;
  v_docx_mime constant text := 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select m.role into v_role
  from public.organization_memberships m
  where m.organization_id = p_organization_id
    and m.user_id = v_user_id
    and m.status = 'active';
  if v_role is null or v_role = 'viewer' then
    raise exception 'Document write access denied' using errcode = '42501';
  end if;

  select d.* into v_document
  from public.documents d
  where d.id = p_document_id
    and d.organization_id = p_organization_id
    and d.status = 'active'
    and d.archived_at is null
  for update;
  if not found then
    raise exception 'Document not found or archived' using errcode = 'P0002';
  end if;

  select v.* into v_existing
  from public.document_versions v
  where v.id = p_version_id
    and v.document_id = p_document_id
    and v.organization_id = p_organization_id;
  if found then
    if v_existing.storage_path <> p_storage_path
       or v_existing.restored_from_version_id is distinct from p_source_version_id
       or v_existing.checksum_sha256 is distinct from p_checksum_sha256
       or v_existing.byte_size <> p_byte_size then
      raise exception 'Restore identifier already registered with different content' using errcode = '23505';
    end if;
    return query select v_existing.version_number;
    return;
  end if;

  select v.* into v_source
  from public.document_versions v
  where v.id = p_source_version_id
    and v.document_id = p_document_id
    and v.organization_id = p_organization_id;
  if not found or v_source.mime_type <> v_docx_mime
     or v_source.checksum_sha256 is null then
    raise exception 'Source DOCX version not found or unverifiable' using errcode = '22023';
  end if;

  select v.* into v_latest
  from public.document_versions v
  where v.document_id = p_document_id
    and v.organization_id = p_organization_id
  order by v.version_number desc
  limit 1;
  if not found or v_latest.id <> p_expected_latest_version_id
     or v_latest.mime_type <> v_docx_mime then
    raise exception 'Document changed since history was opened; reload before restoring' using errcode = '40001';
  end if;

  if p_storage_path <> p_organization_id::text || '/' || p_document_id::text || '/' || p_version_id::text || '/' || p_original_filename
     or p_byte_size < 1 or p_byte_size > 26214400
     or p_checksum_sha256 !~ '^[a-f0-9]{64}$'
     or p_checksum_sha256 <> v_source.checksum_sha256
     or p_original_filename is null
     or char_length(p_original_filename) not between 1 and 255
     or position('/' in p_original_filename) > 0
     or position(chr(92) in p_original_filename) > 0
     or right(lower(p_original_filename), 5) <> '.docx' then
    raise exception 'Invalid restored DOCX metadata' using errcode = '22023';
  end if;

  v_next_version := v_latest.version_number + 1;
  insert into public.document_versions (
    id, document_id, organization_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256, created_by,
    restored_from_version_id
  ) values (
    p_version_id, p_document_id, p_organization_id, v_next_version, p_storage_path,
    p_original_filename, v_docx_mime, p_byte_size, p_checksum_sha256, v_user_id,
    p_source_version_id
  );

  return query select v_next_version;
end;
$$;
