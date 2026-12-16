-- Procurement three-way match: supplier bill lines must reconcile to accepted goods and PO terms.
create table public.purchase_order_expense_line_matches (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  purchase_order_id uuid not null,
  expense_id uuid not null,
  purchase_order_line_id uuid not null references public.purchase_order_lines(id) on delete restrict,
  expense_line_id uuid not null references public.expense_lines(id) on delete restrict,
  quantity numeric(14,3) not null check (quantity > 0 and quantity <= 1000000),
  unit_price_minor bigint not null check (unit_price_minor >= 0),
  tax_rate numeric(6,3) not null check (tax_rate between 0 and 100),
  matched_by uuid not null references auth.users(id) on delete restrict,
  matched_at timestamptz not null default now(),
  constraint po_expense_match_order_fk foreign key (purchase_order_id,organization_id)
    references public.purchase_orders(id,organization_id) on delete restrict,
  constraint po_expense_match_expense_fk foreign key (expense_id,organization_id)
    references public.expenses(id,organization_id) on delete restrict,
  constraint po_expense_match_unique_expense_line unique(expense_line_id)
);
create index po_expense_line_matches_order_idx
  on public.purchase_order_expense_line_matches(purchase_order_id,purchase_order_line_id,matched_at);
create index po_expense_line_matches_expense_idx
  on public.purchase_order_expense_line_matches(expense_id);

alter table public.purchase_order_expense_line_matches enable row level security;
create policy po_expense_line_matches_select_members
  on public.purchase_order_expense_line_matches for select to authenticated
  using (public.is_org_member(organization_id));
grant select on public.purchase_order_expense_line_matches to authenticated;
revoke insert,update,delete on public.purchase_order_expense_line_matches from anon,authenticated,service_role;

create or replace function public.guard_purchase_order_expense_match_immutable()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  raise exception 'Purchase order invoice reconciliation is append-only' using errcode='55000';
end;
$$;
revoke all on function public.guard_purchase_order_expense_match_immutable() from public;
create trigger purchase_order_expense_matches_immutable
before update or delete on public.purchase_order_expense_line_matches
for each row execute function public.guard_purchase_order_expense_match_immutable();

create or replace function public.reconcile_purchase_order_expense(
  target_organization_id uuid,
  target_purchase_order_id uuid,
  target_expense_id uuid,
  target_matches jsonb
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  po public.purchase_orders%rowtype;
  exp public.expenses%rowtype;
  item jsonb;
  exp_line public.expense_lines%rowtype;
  po_line public.purchase_order_lines%rowtype;
  requested_quantity numeric(14,3);
  accepted_quantity numeric(14,3);
  previously_matched numeric(14,3);
  expected_total bigint;
  matched_lines integer:=0;
  expense_lines_count integer;
  match_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_matches is null or jsonb_typeof(target_matches)<>'array' or jsonb_array_length(target_matches) not between 1 and 100 then
    raise exception 'A complete invoice line mapping is required' using errcode='22023';
  end if;

  select * into po from public.purchase_orders
  where id=target_purchase_order_id and organization_id=target_organization_id
  for update;
  if not found or po.status not in ('issued','partially_received','received') then
    raise exception 'An issued purchase order is required' using errcode='23514';
  end if;

  select * into exp from public.expenses
  where id=target_expense_id and organization_id=target_organization_id
  for update;
  if not found then raise exception 'Supplier bill not found' using errcode='P0002'; end if;
  if exp.status<>'draft' or exp.purchase_order_id is not null
     or exp.supplier_contact_id is distinct from po.supplier_contact_id
     or exp.currency is distinct from po.currency then
    raise exception 'Only an unlinked draft supplier bill for the same supplier and currency can be reconciled' using errcode='23514';
  end if;

  select count(*) into expense_lines_count from public.expense_lines
  where expense_id=exp.id and organization_id=target_organization_id;
  if expense_lines_count=0 or expense_lines_count<>jsonb_array_length(target_matches) then
    raise exception 'Every supplier bill line must be reconciled exactly once' using errcode='23514';
  end if;

  for item in select value from jsonb_array_elements(target_matches) loop
    if coalesce(item->>'expense_line_id','') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(item->>'purchase_order_line_id','') !~ '^[0-9a-fA-F-]{36}$'
       or coalesce(item->>'quantity','') !~ '^[0-9]+(\.[0-9]{1,3})?$' then
      raise exception 'Invalid supplier bill line mapping' using errcode='22023';
    end if;
    requested_quantity:=(item->>'quantity')::numeric;
    if requested_quantity<=0 then raise exception 'Reconciled quantity must be positive' using errcode='22023'; end if;

    select * into exp_line from public.expense_lines
    where id=(item->>'expense_line_id')::uuid
      and expense_id=exp.id and organization_id=target_organization_id;
    if not found then raise exception 'Supplier bill line is outside this bill' using errcode='23514'; end if;
    select * into po_line from public.purchase_order_lines
    where id=(item->>'purchase_order_line_id')::uuid
      and purchase_order_id=po.id and organization_id=target_organization_id
    for update;
    if not found then raise exception 'Purchase order line is outside this order' using errcode='23514'; end if;

    if exp_line.quantity<>requested_quantity
       or exp_line.unit_price_minor<>po_line.unit_price_minor
       or exp_line.tax_rate<>po_line.tax_rate
       or exp_line.line_subtotal_minor<>round(requested_quantity*po_line.unit_price_minor)::bigint
       or exp_line.line_tax_minor<>round(round(requested_quantity*po_line.unit_price_minor)*po_line.tax_rate/100)::bigint
       or exp_line.line_total_minor<>(exp_line.line_subtotal_minor+exp_line.line_tax_minor) then
      raise exception 'Supplier bill price, tax or quantity differs from the approved purchase order' using errcode='23514';
    end if;

    select coalesce(sum(i.quantity),0) into accepted_quantity
    from public.goods_receipt_lines grl
    join public.goods_receipt_inspections i
      on i.receipt_line_id=grl.id and i.disposition='accepted'
    where grl.purchase_order_line_id=po_line.id
      and grl.organization_id=target_organization_id;
    select coalesce(sum(m.quantity),0) into previously_matched
    from public.purchase_order_expense_line_matches m
    where m.purchase_order_line_id=po_line.id;
    if previously_matched+requested_quantity>accepted_quantity then
      raise exception 'Supplier bill quantity exceeds accepted and not-yet-invoiced goods' using errcode='23514';
    end if;

    insert into public.purchase_order_expense_line_matches(
      organization_id,purchase_order_id,expense_id,purchase_order_line_id,expense_line_id,
      quantity,unit_price_minor,tax_rate,matched_by
    ) values(
      target_organization_id,po.id,exp.id,po_line.id,exp_line.id,
      requested_quantity,po_line.unit_price_minor,po_line.tax_rate,auth.uid()
    );
    matched_lines:=matched_lines+1;
  end loop;

  if (select count(*) from public.purchase_order_expense_line_matches where expense_id=exp.id)<>expense_lines_count then
    raise exception 'Duplicate or incomplete supplier bill line mapping' using errcode='23514';
  end if;

  update public.expenses set purchase_order_id=po.id where id=exp.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.supplier_bill_reconciled','expense',exp.id,
    jsonb_build_object('purchase_order_id',po.id,'purchase_order_number',po.order_number,'matched_line_count',matched_lines));
  return exp.id;
end;
$$;

revoke all on function public.reconcile_purchase_order_expense(uuid,uuid,uuid,jsonb) from public,anon;
grant execute on function public.reconcile_purchase_order_expense(uuid,uuid,uuid,jsonb) to authenticated;
revoke execute on function public.link_purchase_order_expense(uuid,uuid,uuid) from authenticated;

-- A reconciled draft bill is now a financial evidence record: it cannot be voided,
-- detached from its PO, or have its line values rewritten after matching.
create or replace function public.guard_reconciled_supplier_bill()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if old.purchase_order_id is not null and (
    new.purchase_order_id is distinct from old.purchase_order_id
    or new.status='void'
  ) then
    raise exception 'A reconciled supplier bill cannot be detached or voided' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_reconciled_supplier_bill() from public;
create trigger expenses_reconciled_supplier_bill_guard
before update on public.expenses
for each row execute function public.guard_reconciled_supplier_bill();

create or replace function public.guard_reconciled_supplier_bill_lines()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare parent_expense_id uuid;
begin
  parent_expense_id:=case when tg_op='DELETE' then old.expense_id else new.expense_id end;
  if exists(select 1 from public.expenses e where e.id=parent_expense_id and e.purchase_order_id is not null)
     or (tg_op='UPDATE' and exists(
       select 1 from public.expenses e where e.id=old.expense_id and e.purchase_order_id is not null
     )) then
    raise exception 'Reconciled supplier bill lines are immutable' using errcode='23514';
  end if;
  if tg_op='DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.guard_reconciled_supplier_bill_lines() from public;
create trigger expense_lines_reconciled_supplier_bill_guard
before insert or update or delete on public.expense_lines
for each row execute function public.guard_reconciled_supplier_bill_lines();
