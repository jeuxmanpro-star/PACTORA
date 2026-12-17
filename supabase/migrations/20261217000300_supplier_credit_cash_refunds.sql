-- Supplier credit cash refunds: convert an unused supplier credit into an actual
-- immutable cash receipt, distinct from applying the credit against an expense.
create table public.supplier_credit_note_cash_refunds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  credit_note_id uuid not null,
  account_id uuid not null,
  currency varchar(3) not null,
  amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
  refund_date date not null default current_date,
  method text not null,
  reference text,
  notes text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint supplier_credit_cash_refund_credit_fk foreign key(credit_note_id,organization_id,currency)
    references public.supplier_credit_notes(id,organization_id,currency) on delete restrict,
  constraint supplier_credit_cash_refund_account_fk foreign key(account_id,organization_id,currency)
    references public.cash_accounts(id,organization_id,currency) on delete restrict,
  constraint supplier_credit_cash_refund_method check(method in ('cash','bank_transfer','mobile_money','card','cheque','other')),
  constraint supplier_credit_cash_refund_reference check(reference is null or char_length(reference)<=160),
  constraint supplier_credit_cash_refund_notes check(notes is null or char_length(notes)<=2000)
);
create index supplier_credit_cash_refunds_credit_idx
  on public.supplier_credit_note_cash_refunds(credit_note_id,refund_date desc);
create index supplier_credit_cash_refunds_account_idx
  on public.supplier_credit_note_cash_refunds(account_id,refund_date desc);

alter table public.supplier_credit_note_cash_refunds enable row level security;
create policy supplier_credit_cash_refunds_select_members
  on public.supplier_credit_note_cash_refunds for select to authenticated
  using(public.is_org_member(organization_id));
grant select on public.supplier_credit_note_cash_refunds to authenticated;
revoke insert,update,delete on public.supplier_credit_note_cash_refunds from public,anon,authenticated,service_role;

create trigger supplier_credit_cash_refunds_immutable
before update or delete on public.supplier_credit_note_cash_refunds
for each row execute function public.prevent_supplier_credit_ledger_mutation();

create or replace function public.record_supplier_credit_note_cash_refund(
  target_organization_id uuid,
  target_credit_note_id uuid,
  target_account_id uuid,
  target_amount_minor bigint,
  target_refund_date date,
  target_method text,
  target_reference text default null,
  target_notes text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare credit_row public.supplier_credit_notes%rowtype; account_row public.cash_accounts%rowtype;
  credit_used numeric; refund_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_credit_note_id is null or target_account_id is null
    or target_amount_minor is null or target_amount_minor not between 1 and 9007199254740991
    or target_refund_date is null
    or target_method not in ('cash','bank_transfer','mobile_money','card','cheque','other')
    or (target_reference is not null and char_length(target_reference)>160)
    or (target_notes is not null and char_length(target_notes)>2000) then
    raise exception 'Invalid supplier cash refund details' using errcode='22023';
  end if;
  select * into credit_row from public.supplier_credit_notes
    where id=target_credit_note_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Supplier credit note not found' using errcode='P0002'; end if;
  select * into account_row from public.cash_accounts
    where id=target_account_id and organization_id=target_organization_id
      and currency=credit_row.currency for update;
  if not found or account_row.status<>'active' then
    raise exception 'An active treasury account in the supplier credit currency is required' using errcode='23514';
  end if;
  if target_refund_date<account_row.opening_balance_date then
    raise exception 'Supplier refund date precedes the account opening balance date' using errcode='23514';
  end if;
  select coalesce(sum(a.amount_minor),0) into credit_used
    from public.supplier_credit_note_allocations a where a.credit_note_id=credit_row.id;
  select credit_used+coalesce(sum(r.amount_minor),0) into credit_used
    from public.supplier_credit_note_cash_refunds r where r.credit_note_id=credit_row.id;
  if credit_used+target_amount_minor>credit_row.amount_minor then
    raise exception 'Supplier cash refund exceeds the unused credit note balance' using errcode='23514';
  end if;
  insert into public.supplier_credit_note_cash_refunds(
    organization_id,credit_note_id,account_id,currency,amount_minor,refund_date,
    method,reference,notes,recorded_by
  ) values(
    target_organization_id,credit_row.id,account_row.id,credit_row.currency,target_amount_minor,
    target_refund_date,target_method,nullif(trim(target_reference),''),nullif(trim(target_notes),''),auth.uid()
  ) returning id into refund_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'finance.supplier_credit_cash_refund_received',
    'supplier_credit_note_cash_refund',refund_id,jsonb_build_object(
      'credit_note_id',credit_row.id,'account_id',account_row.id,
      'amount_minor',target_amount_minor,'currency',credit_row.currency,
      'refund_date',target_refund_date,'method',target_method));
  return refund_id;
end;
$$;
revoke all on function public.record_supplier_credit_note_cash_refund(uuid,uuid,uuid,bigint,date,text,text,text) from public,anon;
grant execute on function public.record_supplier_credit_note_cash_refund(uuid,uuid,uuid,bigint,date,text,text,text) to authenticated;

create or replace function public.apply_supplier_credit_note(
  target_organization_id uuid,
  target_credit_note_id uuid,
  target_expense_id uuid,
  target_amount_minor bigint
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare credit_row public.supplier_credit_notes%rowtype; expense_row public.expenses%rowtype;
  credit_used numeric; cash_paid numeric; credit_applied numeric; allocation_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_amount_minor is null or target_amount_minor not between 1 and 9007199254740991 then
    raise exception 'A positive credit allocation is required' using errcode='22023';
  end if;
  select * into credit_row from public.supplier_credit_notes
    where id=target_credit_note_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Supplier credit note not found' using errcode='P0002'; end if;
  select * into expense_row from public.expenses
    where id=target_expense_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Supplier expense not found' using errcode='P0002'; end if;
  if expense_row.status not in ('approved','partially_paid')
    or expense_row.supplier_contact_id is distinct from credit_row.supplier_contact_id
    or expense_row.currency<>credit_row.currency then
    raise exception 'Credit note and approved supplier expense must share supplier and currency' using errcode='23514';
  end if;
  select coalesce(sum(a.amount_minor),0) into credit_used
    from public.supplier_credit_note_allocations a where a.credit_note_id=credit_row.id;
  select credit_used+coalesce(sum(r.amount_minor),0) into credit_used
    from public.supplier_credit_note_cash_refunds r where r.credit_note_id=credit_row.id;
  if credit_used+target_amount_minor>credit_row.amount_minor then
    raise exception 'Credit allocation exceeds the available supplier credit note balance' using errcode='23514';
  end if;
  select coalesce(sum(p.amount_minor),0) into cash_paid
    from public.expense_payments p where p.expense_id=expense_row.id;
  select coalesce(sum(a.amount_minor),0) into credit_applied
    from public.supplier_credit_note_allocations a where a.expense_id=expense_row.id;
  if cash_paid+credit_applied+target_amount_minor>expense_row.total_minor then
    raise exception 'Credit allocation exceeds the outstanding supplier payable' using errcode='23514';
  end if;
  insert into public.supplier_credit_note_allocations(
    organization_id,credit_note_id,expense_id,currency,amount_minor,allocated_by
  ) values(
    target_organization_id,credit_row.id,expense_row.id,credit_row.currency,target_amount_minor,auth.uid()
  ) returning id into allocation_id;
  update public.expenses set status=case
    when cash_paid+credit_applied+target_amount_minor=expense_row.total_minor then 'paid'
    else 'partially_paid' end
  where id=expense_row.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'finance.supplier_credit_applied',
    'supplier_credit_note_allocation',allocation_id,jsonb_build_object(
      'credit_note_id',credit_row.id,'expense_id',expense_row.id,
      'amount_minor',target_amount_minor,'currency',credit_row.currency));
  return allocation_id;
end;
$$;
revoke all on function public.apply_supplier_credit_note(uuid,uuid,uuid,bigint) from public,anon;
grant execute on function public.apply_supplier_credit_note(uuid,uuid,uuid,bigint) to authenticated;


create or replace function public.cash_account_available_balance(
  target_account_id uuid,
  target_as_of_date date
)
returns numeric
language sql
security definer
set search_path = pg_catalog, public
as $$
  select a.opening_balance_minor::numeric + coalesce(sum(m.delta_minor), 0::numeric)
  from public.cash_accounts a
  left join (
    select p.account_id, p.payment_date as movement_date, p.amount_minor::numeric as delta_minor
    from public.sales_payments p
    where p.account_id is not null
    union all
    select r.account_id, r.refund_date, -r.amount_minor::numeric
    from public.sales_refunds r
    where r.account_id is not null
    union all
    select r.account_id, r.refund_date, r.amount_minor::numeric
    from public.supplier_credit_note_cash_refunds r
    union all
    select p.account_id, p.payment_date, -p.amount_minor::numeric
    from public.expense_payments p
    where p.account_id is not null
    union all
    select t.source_account_id, t.transfer_date, -t.amount_minor::numeric
    from public.cash_transfers t
    union all
    select t.destination_account_id, t.transfer_date, t.amount_minor::numeric
    from public.cash_transfers t
    union all
    select a.account_id, p.payment_date, p.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.sales_payments p on a.source_type = 'sales_payment' and p.id = a.source_id
    where p.account_id is null
    union all
    select a.account_id, r.refund_date, -r.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.sales_refunds r on a.source_type = 'sales_refund' and r.id = a.source_id
    where r.account_id is null
    union all
    select a.account_id, p.payment_date, -p.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.expense_payments p on a.source_type = 'expense_payment' and p.id = a.source_id
    where p.account_id is null
  ) m on m.account_id = a.id and m.movement_date <= target_as_of_date
  where a.id = target_account_id
  group by a.id, a.opening_balance_minor;
$$;
revoke all on function public.cash_account_available_balance(uuid, date) from public;


-- The account balance is a current position, not a projection.
-- Keep future-dated events in cash_account_movements, but exclude them from
-- the balance until their value date is reached.

create or replace view public.cash_account_balances
with (security_barrier = true)
as
with movements as (
  select p.account_id, p.payment_date as movement_date, p.amount_minor::numeric as delta_minor
  from public.sales_payments p
  where p.account_id is not null
  union all
  select r.account_id, r.refund_date, -r.amount_minor::numeric
  from public.sales_refunds r
  where r.account_id is not null
  union all
  select r.account_id, r.refund_date, r.amount_minor::numeric
  from public.supplier_credit_note_cash_refunds r
  union all
  select p.account_id, p.payment_date, -p.amount_minor::numeric
  from public.expense_payments p
  where p.account_id is not null
  union all
  select t.source_account_id, t.transfer_date, -t.amount_minor::numeric
  from public.cash_transfers t
  union all
  select t.destination_account_id, t.transfer_date, t.amount_minor::numeric
  from public.cash_transfers t
  union all
  select a.account_id, p.payment_date, p.amount_minor::numeric
  from public.cash_movement_attributions a
  join public.sales_payments p on a.source_type = 'sales_payment' and p.id = a.source_id
  where p.account_id is null
  union all
  select a.account_id, r.refund_date, -r.amount_minor::numeric
  from public.cash_movement_attributions a
  join public.sales_refunds r on a.source_type = 'sales_refund' and r.id = a.source_id
  where r.account_id is null
  union all
  select a.account_id, p.payment_date, -p.amount_minor::numeric
  from public.cash_movement_attributions a
  join public.expense_payments p on a.source_type = 'expense_payment' and p.id = a.source_id
  where p.account_id is null
)
select
  a.organization_id,
  a.id as account_id,
  a.name as account_name,
  a.account_type,
  a.currency,
  a.status,
  a.opening_balance_minor::numeric as opening_balance_minor,
  coalesce(sum(m.delta_minor), 0::numeric) as movement_total_minor,
  a.opening_balance_minor::numeric + coalesce(sum(m.delta_minor), 0::numeric) as balance_minor
from public.cash_accounts a
left join movements m
  on m.account_id = a.id
  and m.movement_date <= current_date
where public.can_manage_org(a.organization_id)
group by a.organization_id, a.id, a.name, a.account_type, a.currency,
         a.status, a.opening_balance_minor;

grant select on public.cash_account_balances to authenticated;


create or replace view public.cash_account_movements
with (security_barrier = true)
as
select
  a.organization_id, a.id as account_id, p.id as movement_id,
  p.payment_date as movement_date, 'receipt'::text as movement_type,
  'in'::text as direction, p.amount_minor::numeric as amount_minor, p.currency,
  'sales_payment'::text as source_type, p.sales_document_id as source_id,
  'Encaissement ' || d.document_number as description, p.reference, p.created_at
from public.sales_payments p
left join public.cash_movement_attributions ma
  on ma.source_type = 'sales_payment' and ma.source_id = p.id
join public.cash_accounts a on a.id = coalesce(p.account_id, ma.account_id)
join public.sales_documents d on d.id = p.sales_document_id and d.organization_id = p.organization_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id, a.id, r.id, r.refund_date, 'refund'::text, 'out'::text,
  r.amount_minor::numeric, r.currency, 'sales_refund'::text, r.sales_document_id,
  'Remboursement ' || d.document_number, r.reference, r.created_at
from public.sales_refunds r
left join public.cash_movement_attributions ma
  on ma.source_type = 'sales_refund' and ma.source_id = r.id
join public.cash_accounts a on a.id = coalesce(r.account_id, ma.account_id)
join public.sales_documents d on d.id = r.sales_document_id and d.organization_id = r.organization_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id, a.id, p.id, p.payment_date, 'expense_payment'::text, 'out'::text,
  p.amount_minor::numeric, p.currency, 'expense_payment'::text, p.expense_id,
  'Décaissement ' || e.expense_number, p.reference, p.created_at
from public.expense_payments p
left join public.cash_movement_attributions ma
  on ma.source_type = 'expense_payment' and ma.source_id = p.id
join public.cash_accounts a on a.id = coalesce(p.account_id, ma.account_id)
join public.expenses e on e.id = p.expense_id and e.organization_id = p.organization_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id, a.id, t.id, t.transfer_date, 'transfer_out'::text, 'out'::text,
  t.amount_minor::numeric, t.currency, 'cash_transfer'::text, t.id,
  'Transfert vers ' || destination.name, t.reference, t.created_at
from public.cash_transfers t
join public.cash_accounts a on a.id = t.source_account_id
join public.cash_accounts destination on destination.id = t.destination_account_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id, a.id, t.id, t.transfer_date, 'transfer_in'::text, 'in'::text,
  t.amount_minor::numeric, t.currency, 'cash_transfer'::text, t.id,
  'Transfert depuis ' || source.name, t.reference, t.created_at
from public.cash_transfers t
join public.cash_accounts a on a.id = t.destination_account_id
join public.cash_accounts source on source.id = t.source_account_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id, a.id, r.id, r.refund_date, 'supplier_refund'::text, 'in'::text,
  r.amount_minor::numeric, r.currency, 'supplier_credit_note_cash_refund'::text, r.id,
  'Remboursement fournisseur ' || cn.credit_note_reference, r.reference, r.created_at
from public.supplier_credit_note_cash_refunds r
join public.cash_accounts a on a.id=r.account_id and a.organization_id=r.organization_id
join public.supplier_credit_notes cn on cn.id=r.credit_note_id and cn.organization_id=r.organization_id
where public.can_manage_org(a.organization_id);
grant select on public.cash_account_movements to authenticated;
