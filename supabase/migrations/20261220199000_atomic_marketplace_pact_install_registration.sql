-- Permit the native PACT format in the private document vault.
update storage.buckets
set allowed_mime_types = array(
  select distinct mime_type
  from unnest(coalesce(allowed_mime_types, array[]::text[]) || array['application/vnd.pactora.document']) as mime_type
)
where id = 'pactora-private-documents';

-- Register the immutable vault version, marketplace installation and download
-- metric in one database transaction after the object has been uploaded.
create or replace function public.register_marketplace_pact_install(
  p_organization_id uuid,
  p_package_id uuid,
  p_document_id uuid,
  p_document_version_id uuid,
  p_storage_path text,
  p_original_filename text,
  p_byte_size bigint,
  p_checksum_sha256 text,
  p_installed_version text
) returns public.organization_marketplace_pact_installs
language plpgsql
security definer
set search_path = public
as $$
declare
  v_package public.marketplace_pact_packages;
  v_install public.organization_marketplace_pact_installs;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.is_org_member(p_organization_id) then raise exception 'Not authorized for this organization'; end if;

  select * into v_package
  from public.marketplace_pact_packages
  where id = p_package_id and status = 'published'
  for share;
  if not found then raise exception 'Published package not found'; end if;

  if v_package.version <> p_installed_version
    or v_package.checksum_sha256 <> p_checksum_sha256
    or v_package.byte_size <> p_byte_size
    or p_checksum_sha256 !~ '^[a-f0-9]{64}$'
    or p_byte_size < 22 or p_byte_size > 52428800
    or p_storage_path <> p_organization_id::text || '/' || p_document_id::text || '/' || p_document_version_id::text || '/document.pact'
    or p_original_filename is null
    or char_length(p_original_filename) not between 1 and 255 then
    raise exception 'Marketplace package metadata changed or is invalid';
  end if;

  if not exists (
    select 1 from public.documents d
    where d.id = p_document_id and d.organization_id = p_organization_id
      and d.created_by = auth.uid() and d.status = 'active'
  ) then raise exception 'Vault document not found'; end if;

  insert into public.document_versions (
    id, document_id, organization_id, version_number, storage_path,
    original_filename, mime_type, byte_size, checksum_sha256, created_by
  ) values (
    p_document_version_id, p_document_id, p_organization_id, 1, p_storage_path,
    p_original_filename, 'application/vnd.pactora.document', p_byte_size,
    p_checksum_sha256, auth.uid()
  );

  insert into public.organization_marketplace_pact_installs (
    organization_id, package_id, document_id, installed_version,
    installed_checksum_sha256, installed_by
  ) values (
    p_organization_id, p_package_id, p_document_id, p_installed_version,
    p_checksum_sha256, auth.uid()
  ) returning * into v_install;

  update public.marketplace_pact_packages
  set download_count = download_count + 1
  where id = p_package_id and status = 'published';

  if not found then raise exception 'Published package was withdrawn during installation'; end if;
  return v_install;
end;
$$;

revoke all on function public.register_marketplace_pact_install(uuid,uuid,uuid,uuid,text,text,bigint,text,text) from public, anon;
grant execute on function public.register_marketplace_pact_install(uuid,uuid,uuid,uuid,text,text,bigint,text,text) to authenticated;
