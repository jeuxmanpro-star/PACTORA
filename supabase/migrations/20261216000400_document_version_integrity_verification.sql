-- Integrity verification audit writes are service-role-only; clients cannot forge outcomes.
create or replace function public.record_document_version_integrity_check(
  target_organization_id uuid,
  target_document_id uuid,
  target_version_id uuid,
  target_actor_user_id uuid,
  target_matches boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    raise exception 'Privileged verification audit writer required' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = target_actor_user_id
      and m.status = 'active'
  ) then
    raise exception 'Active organization membership required' using errcode = '42501';
  end if;
  if not exists (
    select 1
    from public.documents d
    join public.document_versions v
      on v.document_id = d.id and v.organization_id = d.organization_id
    where d.id = target_document_id
      and d.organization_id = target_organization_id
      and v.id = target_version_id
  ) then
    raise exception 'Document version not found' using errcode = 'P0002';
  end if;

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, target_actor_user_id,
    case when target_matches then 'document.version_integrity_verified' else 'document.version_integrity_mismatch' end,
    'document', target_document_id,
    jsonb_build_object('version_id', target_version_id, 'matches', target_matches, 'algorithm', 'sha256')
  );
end;
$$;

revoke all on function public.record_document_version_integrity_check(uuid,uuid,uuid,uuid,boolean) from public, anon, authenticated;
grant execute on function public.record_document_version_integrity_check(uuid,uuid,uuid,uuid,boolean) to service_role;
