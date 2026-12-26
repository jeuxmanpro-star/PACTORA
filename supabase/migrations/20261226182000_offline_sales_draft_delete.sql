-- Allow users to remove only their own cloud draft copies.
create or replace function public.delete_offline_sales_draft(
  target_id uuid,
  target_organization_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_id is null or target_organization_id is null then
    raise exception 'Draft identifiers are required' using errcode = '22023';
  end if;
  if not public.is_org_member(target_organization_id) then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;

  delete from public.offline_sales_drafts
  where id = target_id
    and organization_id = target_organization_id
    and user_id = actor_id;

  return found;
end;
$$;

revoke all on function public.delete_offline_sales_draft(uuid,uuid) from public, anon;
grant execute on function public.delete_offline_sales_draft(uuid,uuid) to authenticated;
