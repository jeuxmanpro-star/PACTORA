-- Supplier refund receipts are real cash inflows, backed by a resolved supplier claim.
-- They are distinct from non-cash supplier credit notes and are reflected in treasury balances.

create table public.supplier_refunds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  claim_id uuid not null,
  supplier_contact_id uuid not null,
  account_id uuid not null,
  amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
  currency varchar(3) not null,
  received_on date not null,
  method text not null check(method in ('cash','bank_transfer','mobile_money','card','cheque','other')),
  reference text not null check(char_length(trim(reference)) between 1 and 160),
  note text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint supplier_refund_claim_fk foreign key(claim_id,organization_id)
    references public.purchase_order_supplier_claims(id,organization_id) on delete restrict,
  constraint supplier_refund_supplier_fk foreign key(supplier_contact_id,organization_id)
    references public.business_contacts(id,organization_id) on delete restrict,
  constraint supplier_refund_account_fk foreign key(account_id,organization_id,currency)
    references public.cash_accounts(id,organization_id,currency) on delete restrict,
  constraint supplier_refund_note check(note is null or char_length(note)<=2000),
  constraint supplier_refund_reference_unique unique(organization_id,supplier_contact_id,reference)
);
create index supplier_refunds_claim_date_idx on public.supplier_refunds(claim_id,received_on,id);
create index supplier_refunds_account_date_idx on public.supplier_refunds(account_id,received_on desc);

alter table public.supplier_refunds enable row level security;
create policy supplier_refunds_select_members on public.supplier_refunds
  for select to authenticated using(public.is_org_member(organization_id));
grant select on public.supplier_refunds to authenticated;
revoke insert,update,delete on public.supplier_refunds from public,anon,authenticated,service_role;

create or replace function public.prevent_supplier_refund_mutation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  raise exception 'Supplier refund receipts are immutable financial evidence' using errcode='55000';
end;
$$;
revoke all on function public.prevent_supplier_refund_mutation() from public;
create trigger supplier_refunds_immutable
before update or delete on public.supplier_refunds
for each row execute function public.prevent_supplier_refund_mutation();

-- The shared treasury account guard also validates supplier refund inflows.
create or replace function public.guard_cash_account_movement()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  movement jsonb:=to_jsonb(new);
  target_account_id uuid;
  target_organization_id uuid;
  target_currency text;
  target_date date;
  target_amount numeric;
  available_balance numeric;
  account_row public.cash_accounts%rowtype;
  date_field text;
  is_outflow boolean;
begin
  if movement->>'account_id' is null then return new; end if;
  target_account_id:=(movement->>'account_id')::uuid;
  target_organization_id:=(movement->>'organization_id')::uuid;
  target_currency:=movement->>'currency';
  target_amount:=(movement->>'amount_minor')::numeric;
  date_field:=case tg_table_name
    when 'sales_payments' then 'payment_date'
    when 'sales_refunds' then 'refund_date'
    when 'expense_payments' then 'payment_date'
    when 'supplier_refunds' then 'received_on'
    else null end;
  if date_field is null then raise exception 'Unsupported cash movement source' using errcode='22023'; end if;
  target_date:=(movement->>date_field)::date;
  is_outflow:=tg_table_name in ('sales_refunds','expense_payments');
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to attribute a cash movement' using errcode='42501';
  end if;
  select * into account_row from public.cash_accounts a
    where a.id=target_account_id and a.organization_id=target_organization_id
      and a.currency=target_currency for update;
  if not found or account_row.status<>'active' then
    raise exception 'An active cash account in the same organization and currency is required' using errcode='23514';
  end if;
  if target_date<account_row.opening_balance_date then
    raise exception 'Cash movement date cannot precede the account opening balance date' using errcode='23514';
  end if;
  if is_outflow then
    available_balance:=public.cash_account_available_balance(target_account_id,target_date);
    if available_balance<target_amount then
      raise exception 'Cash outflow exceeds the available account balance on the movement date' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cash_account_movement() from public;

create trigger supplier_refunds_guard_cash_account
before insert on public.supplier_refunds
for each row execute function public.guard_cash_account_movement();

-- Include supplier refunds as positive movements when enforcing future outflows.
create or replace function public.cash_account_available_balance(
  target_account_id uuid,target_as_of_date date
) returns numeric language sql security definer set search_path=pg_catalog,public as $$
  select a.opening_balance_minor::numeric+coalesce(sum(m.delta_minor),0::numeric)
  from public.cash_accounts a
  left join (
    select p.account_id,p.payment_date movement_date,p.amount_minor::numeric delta_minor
      from public.sales_payments p where p.account_id is not null
    union all
    select r.account_id,r.refund_date,-r.amount_minor::numeric
      from public.sales_refunds r where r.account_id is not null
    union all
    select p.account_id,p.payment_date,-p.amount_minor::numeric
      from public.expense_payments p where p.account_id is not null
    union all
    select t.source_account_id,t.transfer_date,-t.amount_minor::numeric from public.cash_transfers t
    union all
    select t.destination_account_id,t.transfer_date,t.amount_minor::numeric from public.cash_transfers t
    union all
    select a.account_id,p.payment_date,p.amount_minor::numeric
      from public.cash_movement_attributions a join public.sales_payments p
        on a.source_type='sales_payment' and p.id=a.source_id where p.account_id is null
    union all
    select a.account_id,r.refund_date,-r.amount_minor::numeric
      from public.cash_movement_attributions a join public.sales_refunds r
        on a.source_type='sales_refund' and r.id=a.source_id where r.account_id is null
    union all
    select a.account_id,p.payment_date,-p.amount_minor::numeric
      from public.cash_movement_attributions a join public.expense_payments p
        on a.source_type='expense_payment' and p.id=a.source_id where p.account_id is null
    union all
    select sr.account_id,sr.received_on,sr.amount_minor::numeric from public.supplier_refunds sr
  ) m on m.account_id=a.id and m.movement_date<=target_as_of_date
  where a.id=target_account_id group by a.id,a.opening_balance_minor;
$$;
revoke all on function public.cash_account_available_balance(uuid,date) from public;

-- Supplier refund receipts are included in the canonical cash balance read model.
create or replace view public.cash_account_balances
with (security_barrier=true)
as
with movements as (
  select p.account_id,p.payment_date movement_date,p.amount_minor::numeric delta_minor
    from public.sales_payments p where p.account_id is not null
  union all
  select r.account_id,r.refund_date,-r.amount_minor::numeric
    from public.sales_refunds r where r.account_id is not null
  union all
  select p.account_id,p.payment_date,-p.amount_minor::numeric
    from public.expense_payments p where p.account_id is not null
  union all
  select t.source_account_id,t.transfer_date,-t.amount_minor::numeric from public.cash_transfers t
  union all
  select t.destination_account_id,t.transfer_date,t.amount_minor::numeric from public.cash_transfers t
  union all
  select a.account_id,p.payment_date,p.amount_minor::numeric
    from public.cash_movement_attributions a join public.sales_payments p
      on a.source_type='sales_payment' and p.id=a.source_id where p.account_id is null
  union all
  select a.account_id,r.refund_date,-r.amount_minor::numeric
    from public.cash_movement_attributions a join public.sales_refunds r
      on a.source_type='sales_refund' and r.id=a.source_id where r.account_id is null
  union all
  select a.account_id,p.payment_date,-p.amount_minor::numeric
    from public.cash_movement_attributions a join public.expense_payments p
      on a.source_type='expense_payment' and p.id=a.source_id where p.account_id is null
  union all
  select sr.account_id,sr.received_on,sr.amount_minor::numeric from public.supplier_refunds sr
)
select a.organization_id,a.id account_id,a.name account_name,a.account_type,a.currency,a.status,
  a.opening_balance_minor::numeric opening_balance_minor,
  coalesce(sum(m.delta_minor),0::numeric) movement_total_minor,
  a.opening_balance_minor::numeric+coalesce(sum(m.delta_minor),0::numeric) balance_minor
from public.cash_accounts a left join movements m
  on m.account_id=a.id and m.movement_date<=current_date
where public.can_manage_org(a.organization_id)
group by a.organization_id,a.id,a.name,a.account_type,a.currency,a.status,a.opening_balance_minor;
grant select on public.cash_account_balances to authenticated;

-- Add supplier refunds to the cash activity feed without creating a second cash ledger.
create or replace view public.cash_account_movements
with (security_barrier=true)
as
select a.organization_id,a.id account_id,p.id movement_id,p.payment_date movement_date,
  'receipt'::text movement_type,'in'::text direction,p.amount_minor::numeric amount_minor,p.currency,
  'sales_payment'::text source_type,p.sales_document_id source_id,
  'Encaissement '||d.document_number description,p.reference,p.created_at
from public.sales_payments p
left join public.cash_movement_attributions ma
  on ma.source_type='sales_payment' and ma.source_id=p.id
join public.cash_accounts a on a.id=coalesce(p.account_id,ma.account_id)
join public.sales_documents d on d.id=p.sales_document_id and d.organization_id=p.organization_id
where public.can_manage_org(a.organization_id)
union all
select a.organization_id,a.id,r.id,r.refund_date,'refund'::text,'out'::text,r.amount_minor::numeric,
  r.currency,'sales_refund'::text,r.sales_document_id,'Remboursement '||d.document_number,r.reference,r.created_at
from public.sales_refunds r
left join public.cash_movement_attributions ma
  on ma.source_type='sales_refund' and ma.source_id=r.id
join public.cash_accounts a on a.id=coalesce(r.account_id,ma.account_id)
join public.sales_documents d on d.id=r.sales_document_id and d.organization_id=r.organization_id
where public.can_manage_org(a.organization_id)
union all
select a.organization_id,a.id,p.id,p.payment_date,'expense_payment'::text,'out'::text,p.amount_minor::numeric,
  p.currency,'expense_payment'::text,p.expense_id,'Décaissement '||e.expense_number,p.reference,p.created_at
from public.expense_payments p
left join public.cash_movement_attributions ma
  on ma.source_type='expense_payment' and ma.source_id=p.id
join public.cash_accounts a on a.id=coalesce(p.account_id,ma.account_id)
join public.expenses e on e.id=p.expense_id and e.organization_id=p.organization_id
where public.can_manage_org(a.organization_id)
union all
select a.organization_id,a.id,t.id,t.transfer_date,'transfer_out'::text,'out'::text,t.amount_minor::numeric,
  t.currency,'cash_transfer'::text,t.id,'Transfert vers '||destination.name,t.reference,t.created_at
from public.cash_transfers t join public.cash_accounts a on a.id=t.source_account_id
join public.cash_accounts destination on destination.id=t.destination_account_id
where public.can_manage_org(a.organization_id)
union all
select a.organization_id,a.id,t.id,t.transfer_date,'transfer_in'::text,'in'::text,t.amount_minor::numeric,
  t.currency,'cash_transfer'::text,t.id,'Transfert depuis '||source.name,t.reference,t.created_at
from public.cash_transfers t join public.cash_accounts a on a.id=t.destination_account_id
join public.cash_accounts source on source.id=t.source_account_id
where public.can_manage_org(a.organization_id)
union all
select a.organization_id,a.id,sr.id,sr.received_on,'supplier_refund'::text,'in'::text,sr.amount_minor::numeric,
  sr.currency,'supplier_refund'::text,sr.claim_id,'Remboursement fournisseur '||sr.reference,sr.reference,sr.created_at
from public.supplier_refunds sr join public.cash_accounts a on a.id=sr.account_id
where public.can_manage_org(a.organization_id);
grant select on public.cash_account_movements to authenticated;

create or replace function public.record_supplier_refund(
  target_organization_id uuid,target_claim_id uuid,target_account_id uuid,
  target_amount_minor bigint,target_received_on date,target_method text,
  target_reference text,target_note text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare claim_row public.purchase_order_supplier_claims%rowtype;
  supplier_id uuid; refund_total numeric; refund_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_claim_id is null or target_account_id is null
    or target_amount_minor is null or target_amount_minor not between 1 and 9007199254740991
    or target_received_on is null
    or target_method not in ('cash','bank_transfer','mobile_money','card','cheque','other')
    or target_reference is null or char_length(trim(target_reference)) not between 1 and 160
    or (target_note is not null and char_length(target_note)>2000) then
    raise exception 'Invalid supplier refund receipt details' using errcode='22023';
  end if;
  select * into claim_row from public.purchase_order_supplier_claims
    where id=target_claim_id and organization_id=target_organization_id for update;
  if not found or claim_row.status not in ('resolved','closed')
    or claim_row.resolution_code<>'refund_received'
    or claim_row.requested_amount_minor is null then
    raise exception 'A resolved refund claim with a requested amount is required' using errcode='23514';
  end if;
  select supplier_contact_id into supplier_id from public.purchase_orders
    where id=claim_row.purchase_order_id and organization_id=target_organization_id;
  if supplier_id is null then raise exception 'Supplier claim has no valid supplier' using errcode='23514'; end if;
  select coalesce(sum(amount_minor),0) into refund_total from public.supplier_refunds
    where claim_id=claim_row.id;
  if refund_total+target_amount_minor>claim_row.requested_amount_minor then
    raise exception 'Supplier refund receipts exceed the approved claim amount' using errcode='23514';
  end if;
  insert into public.supplier_refunds(
    organization_id,claim_id,supplier_contact_id,account_id,amount_minor,currency,
    received_on,method,reference,note,recorded_by
  ) values(
    target_organization_id,claim_row.id,supplier_id,target_account_id,target_amount_minor,
    claim_row.currency,target_received_on,target_method,trim(target_reference),
    nullif(trim(target_note),''),auth.uid()
  ) returning id into refund_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'finance.supplier_refund_received',
    'supplier_refund',refund_id,jsonb_build_object(
      'claim_id',claim_row.id,'supplier_contact_id',supplier_id,'account_id',target_account_id,
      'amount_minor',target_amount_minor,'currency',claim_row.currency,
      'received_on',target_received_on,'reference',trim(target_reference)));
  return refund_id;
end;
$$;
revoke all on function public.record_supplier_refund(uuid,uuid,uuid,bigint,date,text,text,text) from public,anon;
grant execute on function public.record_supplier_refund(uuid,uuid,uuid,bigint,date,text,text,text) to authenticated;

-- A received refund must be recorded against the exact claim and remain within its approved amount.
create or replace function public.guard_supplier_refund_claim()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare claim_row public.purchase_order_supplier_claims%rowtype; supplier_id uuid; already numeric;
begin
  select * into claim_row from public.purchase_order_supplier_claims
    where id=new.claim_id and organization_id=new.organization_id for update;
  if not found or claim_row.status not in ('resolved','closed')
    or claim_row.resolution_code<>'refund_received'
    or claim_row.currency<>new.currency
    or claim_row.requested_amount_minor is null then
    raise exception 'Supplier refund must reference a resolved refund claim in the same currency' using errcode='23514';
  end if;
  select supplier_contact_id into supplier_id from public.purchase_orders
    where id=claim_row.purchase_order_id and organization_id=new.organization_id;
  if supplier_id is distinct from new.supplier_contact_id then
    raise exception 'Supplier refund supplier differs from the claim supplier' using errcode='23514';
  end if;
  select coalesce(sum(amount_minor),0) into already from public.supplier_refunds
    where claim_id=new.claim_id;
  if already+new.amount_minor>claim_row.requested_amount_minor then
    raise exception 'Supplier refund receipts exceed the approved claim amount' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_supplier_refund_claim() from public;
create trigger supplier_refunds_claim_guard
before insert on public.supplier_refunds
for each row execute function public.guard_supplier_refund_claim();
