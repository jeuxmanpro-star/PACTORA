-- Procurement: explicit rejection with a required reason and immutable decision metadata.
alter table public.purchase_orders
  add column rejected_by uuid references auth.users(id) on delete restrict,
  add column rejected_at timestamptz,
  add column rejection_reason text;

alter table public.purchase_orders drop constraint purchase_orders_status;
alter table public.purchase_orders add constraint purchase_orders_status
  check (status in ('draft','pending_approval','approved','rejected','issued','partially_received','received','cancelled'));

alter table public.purchase_orders drop constraint purchase_orders_approval_pair;
alter table public.purchase_orders add constraint purchase_orders_approval_pair check (
  (status in ('draft','pending_approval','rejected','cancelled') and approved_by is null and approved_at is null)
  or (status in ('approved','issued','partially_received','received') and approved_by is not null and approved_at is not null)
);

alter table public.purchase_orders add constraint purchase_orders_rejection_pair check (
  (status = 'rejected' and rejected_by is not null and rejected_at is not null
    and rejection_reason is not null and char_length(trim(rejection_reason)) between 5 and 1000)
  or (status <> 'rejected' and rejected_by is null and rejected_at is null and rejection_reason is null)
);

create or replace function public.guard_purchase_order_update()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if old.status not in ('draft') and (
    new.supplier_contact_id is distinct from old.supplier_contact_id
    or new.description is distinct from old.description
    or new.currency is distinct from old.currency
    or new.issue_date is distinct from old.issue_date
    or new.expected_date is distinct from old.expected_date
    or new.subtotal_minor is distinct from old.subtotal_minor
    or new.tax_minor is distinct from old.tax_minor
    or new.total_minor is distinct from old.total_minor
  ) then
    raise exception 'Submitted purchase order terms are immutable' using errcode='23514';
  end if;
  if old.status in ('received','rejected','cancelled') and new.status is distinct from old.status then
    raise exception 'Terminal purchase order is immutable' using errcode='23514';
  end if;
  if old.status <> 'rejected' and (
    new.rejected_by is distinct from old.rejected_by
    or new.rejected_at is distinct from old.rejected_at
    or new.rejection_reason is distinct from old.rejection_reason
  ) then
    raise exception 'Purchase order rejection metadata is immutable' using errcode='23514';
  end if;
  return new;
end;
$$;

create or replace function public.reject_purchase_order(
  target_organization_id uuid,
  target_purchase_order_id uuid,
  target_reason text
) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare item public.purchase_orders%rowtype; reason text;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  reason:=nullif(trim(target_reason),'');
  if reason is null or char_length(reason) not between 5 and 1000 then
    raise exception 'A rejection reason between 5 and 1000 characters is required' using errcode='22023';
  end if;
  select * into item
  from public.purchase_orders
  where id=target_purchase_order_id and organization_id=target_organization_id
  for update;
  if not found or item.status<>'pending_approval' or item.created_by=auth.uid() then
    raise exception 'Only a different manager can reject a pending order' using errcode='23514';
  end if;
  update public.purchase_orders
  set status='rejected',rejected_by=auth.uid(),rejected_at=now(),rejection_reason=reason
  where id=item.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.order_rejected','purchase_order',item.id,
    jsonb_build_object('reason',reason,'order_number',item.order_number));
end;
$$;

revoke all on function public.reject_purchase_order(uuid,uuid,text) from public;
grant execute on function public.reject_purchase_order(uuid,uuid,text) to authenticated;
