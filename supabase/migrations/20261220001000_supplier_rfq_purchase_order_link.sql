-- Link supplier RFQs to purchase orders after the purchase-order schema is installed.
do $migration$
begin
  if not exists (
    select 1
    from pg_constraint
    where conname = 'supplier_rfqs_purchase_order_fk'
      and conrelid = 'public.supplier_rfqs'::regclass
  ) then
    alter table public.supplier_rfqs
      add constraint supplier_rfqs_purchase_order_fk
      foreign key (purchase_order_id, organization_id)
      references public.purchase_orders(id, organization_id)
      on delete restrict;
  end if;
end
$migration$;
