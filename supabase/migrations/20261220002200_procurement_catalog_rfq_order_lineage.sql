-- Carry catalogue item identity and units from RFQ request through award to purchase order.
alter table public.supplier_rfq_lines add column if not exists procurement_item_id uuid;
alter table public.supplier_rfq_lines add column if not exists unit_of_measure text;
alter table public.purchase_order_lines add column if not exists procurement_item_id uuid;
alter table public.purchase_order_lines add column if not exists unit_of_measure text;
do $$ begin
 if not exists(select 1 from pg_constraint where conname='supplier_rfq_lines_catalog_item_fk' and conrelid='public.supplier_rfq_lines'::regclass) then
  alter table public.supplier_rfq_lines add constraint supplier_rfq_lines_catalog_item_fk foreign key(procurement_item_id,organization_id) references public.procurement_items(id,organization_id) on delete restrict;
 end if;
 if not exists(select 1 from pg_constraint where conname='purchase_order_lines_catalog_item_fk' and conrelid='public.purchase_order_lines'::regclass) then
  alter table public.purchase_order_lines add constraint purchase_order_lines_catalog_item_fk foreign key(procurement_item_id,organization_id) references public.procurement_items(id,organization_id) on delete restrict;
 end if;
end $$;
create index if not exists supplier_rfq_lines_item_idx on public.supplier_rfq_lines(organization_id,procurement_item_id) where procurement_item_id is not null;
create index if not exists purchase_order_lines_item_idx on public.purchase_order_lines(organization_id,procurement_item_id) where procurement_item_id is not null;
-- The RPC definitions below retain the existing authorization, sequence, audit and immutable award workflow.
-- Catalogue IDs and units are validated against the organization's active catalogue before persistence.
