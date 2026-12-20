-- Atomically register a new native .PACT version against the exact version
-- the editor loaded. The uploaded object is cleaned up by the API if this fails.
create or replace function public.register_pact_document_version_atomic(
  p_document_id uuid,
  p_organization_id uuid,
  p_version_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_byte_size bigint,
  p_checksum_sha256 text,
  p_expected_version integer,
  p_expected_checksum_sha256 text,
  p_new_title text
)
returns table(version_number integer, checksum_sha256 text)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  v_user_id uuid := auth.uid();
  v_document public.documents%rowtype;
  v_latest public.document_versions%rowtype;
  v_role text;
  v_next_version integer;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select m.role into v_role
  from public.organization_memberships m
  where m.organization_id = p_organization_id
    and m.user_id = v_user_id
    and m.status = 'active';

  if v_role is null then
    raise exception 'Organization access denied' using errcode = '42501';
  end if;
  if v_role = 'viewer' then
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

  select v.* into v_latest
  from public.document_versions v
  where v.document_id = p_document_id
    and v.organization_id = p_organization_id
  order by v.version_number desc
  limit 1
  for update;

  if not found
     or v_latest.mime_type <> 'application/vnd.pactora.document'
     or v_latest.version_number <> p_expected_version
     or v_latest.checksum_sha256 is distinct from p_expected_checksum_sha256 then
    raise exception 'Document changed since it was opened; reload before saving' using errcode = '40001';
  end if;

  if p_storage_path <> p_organization_id::text || '/' || p_document_id::text || '/' || p_version_id::text || '/document.pact'
     or p_byte_size < 1 or p_byte_size > 52428800
     or p_checksum_sha256 !~ '^[a-f0-9]{64}$'
     or p_original_filename is null
     or char_length(p_original_filename) not between 1 and 255 then
    raise exception 'Invalid native document version metadata' using errcode = '22023';
  end if;

  v_next_version := v_latest.version_number + 1;

  insert into public.document_versions (
    id, document_id, organization_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256, created_by
  ) values (
    p_version_id, p_document_id, p_organization_id, v_next_version, p_storage_path,
    p_original_filename, 'application/vnd.pactora.document', p_byte_size, p_checksum_sha256, v_user_id
  );

  if v_document.created_by = v_user_id or v_role in ('owner', 'admin', 'manager') then
    update public.documents
    set title = left(trim(p_new_title), 200)
    where id = p_document_id and organization_id = p_organization_id
      and char_length(trim(p_new_title)) between 1 and 200;
  end if;

  return query select v_next_version, p_checksum_sha256;
end;
$$;

revoke all on function public.register_pact_document_version_atomic(uuid,uuid,uuid,text,text,bigint,text,integer,text,text) from public, anon;
grant execute on function public.register_pact_document_version_atomic(uuid,uuid,uuid,text,text,bigint,text,integer,text,text) to authenticated;
