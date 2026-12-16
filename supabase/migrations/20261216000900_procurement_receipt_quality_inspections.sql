-- Procurement: record acceptance/rejection inspection outcomes for delivered quantities.
create table public.goods_receipt_inspections (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  receipt_id uuid not null references public.goods_receipts(id) on delete restrict,
  receipt_line_id uuid not null references public.goods_receipt_lines(id) on delete restrict,
  disposition text not null check (disposition in ('accepted','rejected')),
  quantity numeric(14,3) not null check (quantity > 0 and quantity <= 1000000),
  reason text,
  inspected_by uuid not null references auth.users(id) on delete restrict,
  inspected_at timestamptz not null default now(),
  constraint goods_receipt_inspections_reason_length
    check (reason is null or char_length(trim(reason)) between 1 and 1000),
  constraint goods_receipt_inspections_rejection_reason
    check (disposition <> 'rejected' or char_length(trim(coalesce(reason,''))) between 5 and 1000)
);
create index goods_receipt_inspections_line_idx
  on public.goods_receipt_inspections(receipt_line_id, inspected_at desc, id desc);
create index goods_receipt_inspections_org_idx
  on public.goods_receipt_inspections(organization_id, inspected_at desc);

alter table public.goods_receipt_inspections enable row level security;
create policy goods_receipt_inspections_read_active_member
  on public.goods_receipt_inspections for select to authenticated
  using (public.is_org_member(organization_id));
revoke insert, update, delete on public.goods_receipt_inspections from anon, authenticated, service_role;
grant select on public.goods_receipt_inspections to authenticated;

create or replace function public.guard_goods_receipt_inspection_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  raise exception 'Goods receipt inspection history is append-only' using errcode='55000';
end;
$$;
revoke all on function public.guard_goods_receipt_inspection_immutable() from public;
create trigger goods_receipt_inspections_immutable
before update or delete on public.goods_receipt_inspections
for each row execute function public.guard_goods_receipt_inspection_immutable();

create or replace function public.record_goods_receipt_inspection(
  target_organization_id uuid,
  target_receipt_id uuid,
  target_receipt_line_id uuid,
  target_disposition text,
  target_quantity numeric,
  target_reason text default null
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  receipt_row public.goods_receipts%rowtype;
  line_row public.goods_receipt_lines%rowtype;
  already_inspected numeric(14,3);
  clean_reason text := nullif(trim(target_reason),'');
  inspection_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_disposition is null or target_disposition not in ('accepted','rejected')
     or target_quantity is null or target_quantity <= 0 or target_quantity > 1000000
     or (clean_reason is not null and char_length(clean_reason)>1000)
     or (target_disposition='rejected' and char_length(coalesce(clean_reason,''))<5) then
    raise exception 'Invalid receipt inspection details' using errcode='22023';
  end if;

  select * into receipt_row
  from public.goods_receipts
  where id=target_receipt_id and organization_id=target_organization_id
  for update;
  if not found then
    raise exception 'Goods receipt is unavailable' using errcode='P0002';
  end if;

  select * into line_row
  from public.goods_receipt_lines
  where id=target_receipt_line_id
    and receipt_id=target_receipt_id
    and organization_id=target_organization_id
  for update;
  if not found then
    raise exception 'Receipt line is unavailable' using errcode='P0002';
  end if;

  select coalesce(sum(quantity),0) into already_inspected
  from public.goods_receipt_inspections
  where receipt_line_id=target_receipt_line_id;

  if already_inspected + target_quantity > line_row.quantity then
    raise exception 'Inspected quantity exceeds delivered quantity' using errcode='23514';
  end if;

  insert into public.goods_receipt_inspections(
    organization_id,receipt_id,receipt_line_id,disposition,quantity,reason,inspected_by
  ) values (
    target_organization_id,target_receipt_id,target_receipt_line_id,
    target_disposition,target_quantity,clean_reason,auth.uid()
  ) returning id into inspection_id;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.receipt_inspected','goods_receipt_inspection',inspection_id,
    jsonb_build_object('receipt_id',target_receipt_id,'disposition',target_disposition,'quantity',target_quantity));

  return inspection_id;
end;
$$;
revoke all on function public.record_goods_receipt_inspection(uuid,uuid,uuid,text,numeric,text) from public,anon;
grant execute on function public.record_goods_receipt_inspection(uuid,uuid,uuid,text,numeric,text) to authenticated;
