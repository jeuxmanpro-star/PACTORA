create or replace function public.publish_marketplace_pact_package(
  p_package_id uuid,
  p_organization_id uuid,
  p_publisher_user_id uuid,
  p_creator_name text,
  p_title text,
  p_description text,
  p_category text,
  p_version text,
  p_license text,
  p_storage_path text,
  p_checksum_sha256 text,
  p_byte_size bigint
) returns public.marketplace_pact_packages
language plpgsql
security definer
set search_path = public
as $$
declare
  v_package public.marketplace_pact_packages;
begin
  if auth.uid() is null or auth.uid() <> p_publisher_user_id then
    raise exception 'Authentication required';
  end if;
  if not public.can_manage_org(p_organization_id) then
    raise exception 'Not authorized to publish in this organization';
  end if;
  if p_package_id is null
    or char_length(btrim(coalesce(p_creator_name, ''))) not between 2 and 80
    or char_length(btrim(coalesce(p_title, ''))) not between 3 and 120
    or char_length(btrim(coalesce(p_description, ''))) not between 20 and 2000
    or p_category not in ('document_template','stamp_pack','signature_pack','brand_kit','business_pack','education_pack','other')
    or p_version !~ '^(0|[1-9][0-9]*)[.](0|[1-9][0-9]*)[.](0|[1-9][0-9]*)(-([0-9A-Za-z-]+[.]?)+)?([+]([0-9A-Za-z-]+[.]?)+)?$'
    or p_license not in ('CC0-1.0','CC-BY-4.0','CC-BY-SA-4.0','MIT','Apache-2.0','proprietary')
    or p_storage_path <> p_organization_id::text || '/' || p_package_id::text || '/' || p_version || '.pact'
    or p_checksum_sha256 !~ '^[a-f0-9]{64}$'
    or p_byte_size < 22 or p_byte_size > 52428800 then
    raise exception 'Invalid marketplace package metadata';
  end if;

  insert into public.marketplace_pact_packages (
    id, publisher_organization_id, publisher_user_id, creator_name,
    title, description, category, version, license, storage_path,
    checksum_sha256, byte_size, status
  ) values (
    p_package_id, p_organization_id, p_publisher_user_id, btrim(p_creator_name),
    btrim(p_title), btrim(p_description), p_category, p_version, p_license,
    p_storage_path, p_checksum_sha256, p_byte_size, 'published'
  ) returning * into v_package;

  insert into public.marketplace_pact_package_versions (
    package_id, version, storage_path, checksum_sha256, byte_size,
    release_notes, published_by
  ) values (
    p_package_id, p_version, p_storage_path, p_checksum_sha256, p_byte_size,
    'Version initiale', p_publisher_user_id
  );

  return v_package;
end;
$$;

revoke all on function public.publish_marketplace_pact_package(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint) from public, anon;
grant execute on function public.publish_marketplace_pact_package(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint) to authenticated;
