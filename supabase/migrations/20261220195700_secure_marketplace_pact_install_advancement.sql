revoke update on public.organization_marketplace_pact_installs from authenticated;
drop policy if exists organization_marketplace_pact_installs_update on public.organization_marketplace_pact_installs;
create or replace function public.advance_marketplace_pact_install(
 p_install_id uuid,p_version text,p_checksum_sha256 text,p_document_version_id uuid
) returns void
language plpgsql security definer set search_path=public
as $$
declare v_install public.organization_marketplace_pact_installs;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v_install from public.organization_marketplace_pact_installs where id=p_install_id for update;
 if not found or not public.is_org_member(v_install.organization_id) then raise exception 'Installation not found or not authorized'; end if;
 if not exists(select 1 from public.marketplace_pact_package_versions v where v.package_id=v_install.package_id and v.version=p_version and v.checksum_sha256=p_checksum_sha256) then
  raise exception 'Published package version does not match';
 end if;
 if not exists(select 1 from public.document_versions d where d.id=p_document_version_id and d.document_id=v_install.document_id and d.organization_id=v_install.organization_id and d.checksum_sha256=p_checksum_sha256) then
  raise exception 'Vault document version does not match';
 end if;
 update public.organization_marketplace_pact_installs
 set installed_version=p_version,installed_checksum_sha256=p_checksum_sha256,updated_at=now()
 where id=p_install_id;
end;
$$;
revoke all on function public.advance_marketplace_pact_install(uuid,text,text,uuid) from public,anon;
grant execute on function public.advance_marketplace_pact_install(uuid,text,text,uuid) to authenticated;
