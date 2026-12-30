-- A contract cannot be marked completed while operational obligations remain open.
-- Obligations must be fulfilled, waived or cancelled before contract completion.

create or replace function public.change_contract_status(
  target_organization_id uuid,
  target_contract_id uuid,
  target_status text
)
returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  contract_row public.contracts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to change contract status' using errcode = '42501';
  end if;
  if target_status not in ('active','completed','terminated','archived') then
    raise exception 'Invalid contract status transition' using errcode = '22023';
  end if;

  select * into contract_row
  from public.contracts
  where id = target_contract_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;

  if (contract_row.status = 'draft' and target_status not in ('active','archived'))
     or (contract_row.status = 'active' and target_status not in ('completed','terminated','archived'))
     or contract_row.status in ('completed','terminated','archived') then
    raise exception 'Contract status transition is not permitted' using errcode = '23514';
  end if;

  if target_status = 'completed' and exists (
    select 1
    from public.contract_obligations o
    where o.contract_id = target_contract_id
      and o.organization_id = target_organization_id
      and o.status in ('open','in_progress')
  ) then
    raise exception 'All contract obligations must be fulfilled, waived or cancelled before completion'
      using errcode = '23514';
  end if;

  update public.contracts
  set status = target_status, updated_at = now()
  where id = target_contract_id;

  insert into public.contract_events(
    organization_id, contract_id, event_type, actor_user_id, details
  ) values (
    target_organization_id, target_contract_id, 'contract.status_changed', auth.uid(),
    jsonb_build_object('from', contract_row.status, 'to', target_status)
  );

  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'contract.status_changed', 'contract', target_contract_id,
    jsonb_build_object('from', contract_row.status, 'to', target_status)
  );
end;
$$;

revoke all on function public.change_contract_status(uuid,uuid,text) from public;
grant execute on function public.change_contract_status(uuid,uuid,text) to authenticated;
