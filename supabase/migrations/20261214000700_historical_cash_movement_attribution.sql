-- Controlled, immutable attribution of historical cash movements.
-- Source ledgers remain untouched; this table records only the account attribution.

create table public.cash_movement_attributions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  source_type text not null,
  source_id uuid not null,
  account_id uuid not null,
  currency varchar(3) not null,
  movement_date date not null,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint cash_movement_attributions_source_type
    check (source_type in ('sales_payment', 'sales_refund', 'expense_payment')),
  constraint cash_movement_attributions_currency
    check (currency ~ '^[A-Z]{3}$'),
  constraint cash_movement_attributions_unique_source
    unique (source_type, source_id),
  constraint cash_movement_attributions_account_fk
    foreign key (account_id, organization_id, currency)
    references public.cash_accounts(id, organization_id, currency) on delete restrict
);
create index cash_movement_attributions_org_date_idx
  on public.cash_movement_attributions (organization_id, movement_date desc);
create index cash_movement_attributions_account_date_idx
  on public.cash_movement_attributions (account_id, movement_date desc);

create or replace function public.guard_cash_movement_attribution_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'Historical cash movement attributions are immutable'
      using errcode = '23514';
  end if;
  if not public.can_manage_org(new.organization_id) then
    raise exception 'A manager role is required to attribute a cash movement'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cash_movement_attribution_immutable() from public;
create trigger cash_movement_attributions_guard_immutable
before insert or update or delete on public.cash_movement_attributions
for each row execute function public.guard_cash_movement_attribution_immutable();

alter table public.cash_movement_attributions enable row level security;
revoke all on public.cash_movement_attributions from anon, authenticated;
grant select on public.cash_movement_attributions to authenticated;
create policy cash_movement_attributions_select_managers
on public.cash_movement_attributions
for select to authenticated
using (public.can_manage_org(organization_id));

create or replace function public.attribute_historical_cash_movement(
  target_organization_id uuid,
  target_source_type text,
  target_source_id uuid,
  target_account_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  source_organization_id uuid;
  source_currency varchar(3);
  source_date date;
  source_amount bigint;
  source_account_id uuid;
  account_row public.cash_accounts%rowtype;
  attribution_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to attribute a cash movement'
      using errcode = '42501';
  end if;
  if target_source_type is null
     or target_source_type not in ('sales_payment', 'sales_refund', 'expense_payment')
     or target_source_id is null or target_account_id is null then
    raise exception 'Invalid historical cash movement reference' using errcode = '22023';
  end if;

  if target_source_type = 'sales_payment' then
    select p.organization_id, p.currency, p.payment_date, p.amount_minor, p.account_id
      into source_organization_id, source_currency, source_date, source_amount, source_account_id
    from public.sales_payments p
    where p.id = target_source_id and p.organization_id = target_organization_id
    for share;
  elsif target_source_type = 'sales_refund' then
    select r.organization_id, r.currency, r.refund_date, r.amount_minor, r.account_id
      into source_organization_id, source_currency, source_date, source_amount, source_account_id
    from public.sales_refunds r
    where r.id = target_source_id and r.organization_id = target_organization_id
    for share;
  else
    select p.organization_id, p.currency, p.payment_date, p.amount_minor, p.account_id
      into source_organization_id, source_currency, source_date, source_amount, source_account_id
    from public.expense_payments p
    where p.id = target_source_id and p.organization_id = target_organization_id
    for share;
  end if;

  if not found then
    raise exception 'Historical cash movement not found in this organization'
      using errcode = 'P0002';
  end if;
  if source_account_id is not null then
    raise exception 'This cash movement already has a direct account attribution'
      using errcode = '23514';
  end if;

  select * into account_row
  from public.cash_accounts a
  where a.id = target_account_id
    and a.organization_id = target_organization_id
    and a.currency = source_currency
  for update;

  if not found or account_row.status <> 'active' then
    raise exception 'An active account in the same organization and currency is required'
      using errcode = '23514';
  end if;
  if source_date < account_row.opening_balance_date then
    raise exception 'Movement date precedes the account opening balance date'
      using errcode = '23514';
  end if;

  insert into public.cash_movement_attributions (
    organization_id, source_type, source_id, account_id,
    currency, movement_date, recorded_by
  ) values (
    target_organization_id, target_source_type, target_source_id, target_account_id,
    source_currency, source_date, actor_id
  ) returning id into attribution_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'cash_movement.attributed',
    'cash_movement_attribution', attribution_id,
    jsonb_build_object(
      'source_type', target_source_type,
      'source_id', target_source_id,
      'account_id', target_account_id,
      'amount_minor', source_amount,
      'currency', source_currency,
      'movement_date', source_date
    )
  );

  return attribution_id;
end;
$$;
revoke all on function public.attribute_historical_cash_movement(uuid, text, uuid, uuid) from public;
grant execute on function public.attribute_historical_cash_movement(uuid, text, uuid, uuid) to authenticated;

-- Extend derived balances with reconciled historical movements. Directly attributed
-- source rows and separately attributed rows are mutually exclusive by construction.
create or replace view public.cash_account_balances
with (security_barrier = true)
as
with movements as (
  select p.account_id, p.amount_minor::numeric as delta_minor
  from public.sales_payments p
  where p.account_id is not null
  union all
  select r.account_id, -r.amount_minor::numeric
  from public.sales_refunds r
  where r.account_id is not null
  union all
  select p.account_id, -p.amount_minor::numeric
  from public.expense_payments p
  where p.account_id is not null
  union all
  select t.source_account_id, -t.amount_minor::numeric
  from public.cash_transfers t
  union all
  select t.destination_account_id, t.amount_minor::numeric
  from public.cash_transfers t
  union all
  select a.account_id, p.amount_minor::numeric
  from public.cash_movement_attributions a
  join public.sales_payments p on a.source_type = 'sales_payment' and p.id = a.source_id
  where p.account_id is null
  union all
  select a.account_id, -r.amount_minor::numeric
  from public.cash_movement_attributions a
  join public.sales_refunds r on a.source_type = 'sales_refund' and r.id = a.source_id
  where r.account_id is null
  union all
  select a.account_id, -p.amount_minor::numeric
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
left join movements m on m.account_id = a.id
where public.can_manage_org(a.organization_id)
group by a.organization_id, a.id, a.name, a.account_type, a.currency,
         a.status, a.opening_balance_minor;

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
where public.can_manage_org(a.organization_id);

grant select on public.cash_account_balances, public.cash_account_movements to authenticated;


-- Manager-only queue of source-ledger movements that still have no cash account.
-- It deliberately returns source rows, not a second writable reconciliation ledger.
create or replace view public.cash_unattributed_movements
with (security_barrier = true)
as
select
  p.organization_id,
  'sales_payment'::text as source_type,
  p.id as source_id,
  p.payment_date as movement_date,
  'in'::text as direction,
  p.amount_minor::numeric as amount_minor,
  p.currency,
  'Encaissement ' || d.document_number as description,
  p.reference,
  p.created_at
from public.sales_payments p
join public.sales_documents d on d.id = p.sales_document_id and d.organization_id = p.organization_id
where p.account_id is null
  and not exists (
    select 1 from public.cash_movement_attributions a
    where a.source_type = 'sales_payment' and a.source_id = p.id
  )
  and public.can_manage_org(p.organization_id)
union all
select
  r.organization_id,
  'sales_refund'::text,
  r.id,
  r.refund_date,
  'out'::text,
  r.amount_minor::numeric,
  r.currency,
  'Remboursement ' || d.document_number,
  r.reference,
  r.created_at
from public.sales_refunds r
join public.sales_documents d on d.id = r.sales_document_id and d.organization_id = r.organization_id
where r.account_id is null
  and not exists (
    select 1 from public.cash_movement_attributions a
    where a.source_type = 'sales_refund' and a.source_id = r.id
  )
  and public.can_manage_org(r.organization_id)
union all
select
  p.organization_id,
  'expense_payment'::text,
  p.id,
  p.payment_date,
  'out'::text,
  p.amount_minor::numeric,
  p.currency,
  'Décaissement ' || e.expense_number,
  p.reference,
  p.created_at
from public.expense_payments p
join public.expenses e on e.id = p.expense_id and e.organization_id = p.organization_id
where p.account_id is null
  and not exists (
    select 1 from public.cash_movement_attributions a
    where a.source_type = 'expense_payment' and a.source_id = p.id
  )
  and public.can_manage_org(p.organization_id);

grant select on public.cash_unattributed_movements to authenticated;


-- Internal transfers are limited to the source account's currently derived balance.
-- The account rows are already locked in deterministic order by the transfer RPC;
-- movement-insert guards take a share lock on the same account, so this check is
-- serialized against concurrent receipts, refunds and expense payments.
create or replace function public.create_cash_transfer(
  target_organization_id uuid,
  target_source_account_id uuid,
  target_destination_account_id uuid,
  target_amount_minor bigint,
  target_currency varchar,
  target_transfer_date date,
  target_reference text default null,
  target_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  source_row public.cash_accounts%rowtype;
  destination_row public.cash_accounts%rowtype;
  source_balance numeric;
  transfer_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to transfer cash' using errcode = '42501';
  end if;
  if target_source_account_id is null or target_destination_account_id is null
     or target_source_account_id = target_destination_account_id
     or target_amount_minor is null or target_amount_minor <= 0
     or target_amount_minor > 9007199254740991
     or target_currency is null or upper(target_currency) !~ '^[A-Z]{3}$'
     or target_transfer_date is null
     or (target_reference is not null and char_length(target_reference) > 160)
     or (target_notes is not null and char_length(target_notes) > 2000) then
    raise exception 'Invalid cash transfer details' using errcode = '22023';
  end if;
  if target_transfer_date > current_date then
    raise exception 'A posted cash transfer cannot have a future value date'
      using errcode = '22023';
  end if;

  -- Stable lock order serializes transfers against all account-attributed source
  -- movements and historical attributions, whose guards also lock account rows.
  perform a.id
  from public.cash_accounts a
  where a.organization_id = target_organization_id
    and a.id in (target_source_account_id, target_destination_account_id)
  order by a.id
  for update;

  select * into source_row from public.cash_accounts
  where id = target_source_account_id and organization_id = target_organization_id
    and currency = upper(target_currency);
  select * into destination_row from public.cash_accounts
  where id = target_destination_account_id and organization_id = target_organization_id
    and currency = upper(target_currency);

  if source_row.id is null or destination_row.id is null
     or source_row.status <> 'active' or destination_row.status <> 'active' then
    raise exception 'Both transfer accounts must be active and share organization and currency'
      using errcode = '23514';
  end if;
  if target_transfer_date < source_row.opening_balance_date
     or target_transfer_date < destination_row.opening_balance_date then
    raise exception 'Transfer date cannot precede either account opening date'
      using errcode = '23514';
  end if;

  -- Calculate availability as of the transfer date, not as of today. A receipt
  -- posted for a later date must never fund an earlier-dated transfer.
  select source_row.opening_balance_minor::numeric + coalesce(sum(m.delta_minor), 0::numeric)
    into source_balance
  from (
    select p.amount_minor::numeric as delta_minor
    from public.sales_payments p
    where p.account_id = target_source_account_id and p.payment_date <= target_transfer_date
    union all
    select -r.amount_minor::numeric
    from public.sales_refunds r
    where r.account_id = target_source_account_id and r.refund_date <= target_transfer_date
    union all
    select -p.amount_minor::numeric
    from public.expense_payments p
    where p.account_id = target_source_account_id and p.payment_date <= target_transfer_date
    union all
    select -t.amount_minor::numeric
    from public.cash_transfers t
    where t.source_account_id = target_source_account_id and t.transfer_date <= target_transfer_date
    union all
    select t.amount_minor::numeric
    from public.cash_transfers t
    where t.destination_account_id = target_source_account_id and t.transfer_date <= target_transfer_date
    union all
    select p.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.sales_payments p on a.source_type = 'sales_payment' and p.id = a.source_id
    where a.account_id = target_source_account_id and p.account_id is null
      and p.payment_date <= target_transfer_date
    union all
    select -r.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.sales_refunds r on a.source_type = 'sales_refund' and r.id = a.source_id
    where a.account_id = target_source_account_id and r.account_id is null
      and r.refund_date <= target_transfer_date
    union all
    select -p.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.expense_payments p on a.source_type = 'expense_payment' and p.id = a.source_id
    where a.account_id = target_source_account_id and p.account_id is null
      and p.payment_date <= target_transfer_date
  ) m;

  if source_balance < target_amount_minor then
    raise exception 'Transfer exceeds the available source balance on the transfer date'
      using errcode = '23514';
  end if;

  insert into public.cash_transfers (
    organization_id, source_account_id, destination_account_id,
    amount_minor, currency, transfer_date, reference, notes, recorded_by
  ) values (
    target_organization_id, target_source_account_id, target_destination_account_id,
    target_amount_minor, upper(target_currency), target_transfer_date,
    target_reference, target_notes, auth.uid()
  ) returning id into transfer_id;

  return transfer_id;
end;
$$;
revoke all on function public.create_cash_transfer(uuid, uuid, uuid, bigint, varchar, date, text, text) from public;
grant execute on function public.create_cash_transfer(uuid, uuid, uuid, bigint, varchar, date, text, text) to authenticated;
