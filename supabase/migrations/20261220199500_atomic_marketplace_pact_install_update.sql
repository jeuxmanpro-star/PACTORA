create or replace function public.advance_marketplace_pact_install_atomic(
 p_install_id uuid,
 p_expected_version text,
 p_expected_checksum_sha256 text,
 p_next_version text,
 p_next_checksum_sha256 text,
 p_byte_size bigint,
 p_document_version_id uuid,
 p_storage_path text,
 p_original_filename text
) returns void
language plpgsql
security definer
set search_path = public
as $$
declare
 v_install public.organization_marketplace_pact_installs;
 v_release public.marketplace_pact_package_versions;
 v_document public.documents;
 v_latest public.document_versions;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;

 select * into v_install
 from public.organization_marketplace_pact_installs
 where id = p_install_id
 for update;
 if not found or not public.is_org_member(v_install.organization_id) then
   raise exception 'Installation not found or not authorized';
 end if;

 if v_install.installed_version <> p_expected_version
   or v_install.installed_checksum_sha256 <> p_expected_checksum_sha256 then
   raise exception 'Installation changed during update. Refresh and retry';
 end if;

 select * into v_document
 from public.documents
 where id = v_install.document_id
   and organization_id = v_install.organization_id
   and status = 'active'
 for update;
 if not found then raise exception 'Installed document is not active'; end if;

 select * into v_release
 from public.marketplace_pact_package_versions
 where package_id = v_install.package_id
   and version = p_next_version
   and checksum_sha256 = p_next_checksum_sha256
   and byte_size = p_byte_size;
 if not found then raise exception 'Published package version does not match'; end if;

 select * into v_latest
 from public.document_versions
 where document_id = v_install.document_id
   and organization_id = v_install.organization_id
 order by version_number desc
 limit 1;
 if not found
   or v_latest.checksum_sha256 <> p_expected_checksum_sha256 then
   raise exception 'Local document changes detected. Update cancelled';
 end if;

 if p_next_checksum_sha256 !~ '^[a-f0-9]{64}$'
   or p_byte_size < 22 or p_byte_size > 52428800
   or p_storage_path <> v_install.organization_id::text || '/' || v_install.document_id::text || '/' || p_document_version_id::text || '/document.pact'
   or p_original_filename is null
   or char_length(p_original_filename) not between 1 and 255 then
   raise exception 'Invalid document version metadata';
 end if;

 insert into public.document_versions (
   id, document_id, organization_id, version_number, storage_path,
   original_filename, mime_type, byte_size, checksum_sha256, created_by
 ) values (
   p_document_version_id, v_install.document_id, v_install.organization_id,
   v_latest.version_number + 1, p_storage_path, p_original_filename,
   'application/vnd.pactora.document', p_byte_size,
   p_next_checksum_sha256, auth.uid()
 );

 update public.organization_marketplace_pact_installs
 set installed_version = p_next_version,
     installed_checksum_sha256 = p_next_checksum_sha256,
     updated_at = now()
 where id = p_install_id;
end;
$$;

revoke all on function public.advance_marketplace_pact_install_atomic(uuid,text,text,text,text,bigint,uuid,text,text) from public, anon;
grant execute on function public.advance_marketplace_pact_install_atomic(uuid,text,text,text,text,bigint,uuid,text,text) to authenticated;
