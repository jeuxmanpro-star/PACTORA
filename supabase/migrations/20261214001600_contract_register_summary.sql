-- Exact organization-wide contract metrics, independent of bounded UI result sets.
-- The organization's IANA timezone defines the reporting date.
create or replace function public.get_contract_register_summary(target_organization_id uuid)
returns table (
  as_of_date date,
  total_contracts bigint,
  active_contracts bigint,
  open_obligations bigint,
  due_soon_obligations bigint,
  overdue_obligations bigint
)
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  organization_timezone text;
  organization_today date;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to view contract summaries' using errcode = '42501';
  end if;

  select o.timezone into organization_timezone
  from public.organizations o
  where o.id = target_organization_id;
  if not found then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;

  organization_today := (now() at time zone organization_timezone)::date;

  return query
  select
    organization_today,
    (select count(*) from public.contracts c
      where c.organization_id = target_organization_id),
    (select count(*) from public.contracts c
      where c.organization_id = target_organization_id and c.status = 'active'),
    (select count(*) from public.contract_obligations o
      join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id
      where o.organization_id = target_organization_id
        and c.status = 'active' and o.status in ('open','in_progress')),
    (select count(*) from public.contract_obligations o
      join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id
      where o.organization_id = target_organization_id
        and c.status = 'active' and o.status in ('open','in_progress')
        and o.due_date between organization_today and organization_today + 7),
    (select count(*) from public.contract_obligations o
      join public.contracts c on c.id = o.contract_id and c.organization_id = o.organization_id
      where o.organization_id = target_organization_id
        and c.status = 'active' and o.status in ('open','in_progress')
        and o.due_date < organization_today);
end;
$$;

revoke all on function public.get_contract_register_summary(uuid) from public, anon;
grant execute on function public.get_contract_register_summary(uuid) to authenticated;
