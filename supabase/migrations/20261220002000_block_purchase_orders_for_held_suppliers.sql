-- Prevent new purchase commitments to a supplier explicitly placed on hold.
create or replace function public.prevent_purchase_order_for_held_supplier()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  if exists (
    select 1 from public.supplier_profiles p
    where p.organization_id=new.organization_id
      and p.supplier_contact_id=new.supplier_contact_id
      and p.status='on_hold'
  ) then
    raise exception 'Supplier is on hold; a manager must reactivate the supplier before creating a purchase order'
      using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.prevent_purchase_order_for_held_supplier() from public,anon,authenticated;
create trigger purchase_orders_supplier_hold_guard
before insert on public.purchase_orders
for each row execute function public.prevent_purchase_order_for_held_supplier();
