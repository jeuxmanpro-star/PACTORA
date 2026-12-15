-- Organization-wide priority queue, independent of the current register page.
create index if not exists contract_obligations_priority_idx
  on public.contract_obligations(organization_id, due_date, created_at, id)
  include (contract_id, title, obligation_type, status)
  where status in ('open','in_progress');

create or replace function public.get_contract_priority_obligations(target_organization_id uuid)
returns table (
  as_of_date date,
  obligation_id uuid,
  contract_id uuid,
  contract_number text,
  contract_title text,
  obligation_title text,
  obligation_type text,
  status text,
  due_date date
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
    raise exception 'A manager role is required to view contract priorities' using errcode = '42501';
  end if;

  select o.timezone into organization_timezone
  from public.organizations o
  where o.id = target_organization_id;
  if not found then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;
  organization_today := (now() at time zone organization_timezone)::date;

  return query
  select organization_today, o.id, c.id, c.contract_number, c.title,
         o.title, o.obligation_type, o.status, o.due_date
  from public.contract_obligations o
  join public.contracts c
    on c.id = o.contract_id and c.organization_id = o.organization_id
  where o.organization_id = target_organization_id
    and c.status = 'active'
    and o.status in ('open','in_progress')
    and o.due_date is not null
    and o.due_date <= organization_today + 7
  order by o.due_date asc, o.created_at asc, o.id asc
  limit 8;
end;
$$;

revoke all on function public.get_contract_priority_obligations(uuid) from public, anon;
grant execute on function public.get_contract_priority_obligations(uuid) to authenticated;
