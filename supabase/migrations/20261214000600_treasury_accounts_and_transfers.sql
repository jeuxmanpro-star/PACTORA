-- PACTORA treasury foundation: named cash accounts and attribution of existing immutable ledgers.
-- Existing payment/refund/expense-payment rows remain valid with a NULL account_id until explicitly attributed.

create table public.cash_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  account_type text not null,
  currency varchar(3) not null,
  opening_balance_minor bigint not null default 0,
  opening_balance_date date not null default current_date,
  status text not null default 'active',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  archived_by uuid references auth.users(id) on delete restrict,
  archived_at timestamptz,
  constraint cash_accounts_name check (char_length(trim(name)) between 2 and 120),
  constraint cash_accounts_type check (account_type in ('cash', 'bank', 'mobile_money', 'card_clearing', 'other')),
  constraint cash_accounts_currency check (currency ~ '^[A-Z]{3}$'),
  constraint cash_accounts_opening_balance check (
    opening_balance_minor between -9007199254740991 and 9007199254740991
  ),
  constraint cash_accounts_opening_date check (opening_balance_date <= current_date),
  constraint cash_accounts_status check (status in ('active', 'archived')),
  constraint cash_accounts_archive_pair check (
    (status = 'active' and archived_by is null and archived_at is null)
    or (status = 'archived' and archived_by is not null and archived_at is not null)
  ),
  constraint cash_accounts_id_org_currency_unique unique (id, organization_id, currency),
  constraint cash_accounts_org_name_currency_unique unique (organization_id, currency, name)
);
create index cash_accounts_org_status_idx on public.cash_accounts (organization_id, status, currency);

alter table public.sales_payments add column account_id uuid;
alter table public.sales_payments
  add constraint sales_payments_cash_account_fk
  foreign key (account_id, organization_id, currency)
  references public.cash_accounts(id, organization_id, currency) on delete restrict;
create index sales_payments_account_date_idx
  on public.sales_payments (account_id, payment_date desc) where account_id is not null;

alter table public.sales_refunds add column account_id uuid;
alter table public.sales_refunds
  add constraint sales_refunds_cash_account_fk
  foreign key (account_id, organization_id, currency)
  references public.cash_accounts(id, organization_id, currency) on delete restrict;
create index sales_refunds_account_date_idx
  on public.sales_refunds (account_id, refund_date desc) where account_id is not null;

alter table public.expense_payments add column account_id uuid;
alter table public.expense_payments
  add constraint expense_payments_cash_account_fk
  foreign key (account_id, organization_id, currency)
  references public.cash_accounts(id, organization_id, currency) on delete restrict;
create index expense_payments_account_date_idx
  on public.expense_payments (account_id, payment_date desc) where account_id is not null;

create or replace function public.guard_cash_account_movement()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  movement jsonb := to_jsonb(new);
  target_account_id uuid;
  target_organization_id uuid;
  target_currency text;
  target_date date;
  account_row public.cash_accounts%rowtype;
  date_field text;
begin
  if movement ->> 'account_id' is null then
    return new;
  end if;

  target_account_id := (movement ->> 'account_id')::uuid;
  target_organization_id := (movement ->> 'organization_id')::uuid;
  target_currency := movement ->> 'currency';
  date_field := case tg_table_name
    when 'sales_payments' then 'payment_date'
    when 'sales_refunds' then 'refund_date'
    when 'expense_payments' then 'payment_date'
    else null
  end;
  if date_field is null then
    raise exception 'Unsupported cash movement source' using errcode = '22023';
  end if;
  target_date := (movement ->> date_field)::date;

  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to attribute a cash movement'
      using errcode = '42501';
  end if;

  select * into account_row
  from public.cash_accounts a
  where a.id = target_account_id
    and a.organization_id = target_organization_id
    and a.currency = target_currency
  for share;

  if not found or account_row.status <> 'active' then
    raise exception 'An active cash account in the same organization and currency is required'
      using errcode = '23514';
  end if;
  if target_date < account_row.opening_balance_date then
    raise exception 'Cash movement date cannot precede the account opening balance date'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cash_account_movement() from public;

create trigger sales_payments_guard_cash_account
before insert on public.sales_payments
for each row execute function public.guard_cash_account_movement();
create trigger sales_refunds_guard_cash_account
before insert on public.sales_refunds
for each row execute function public.guard_cash_account_movement();
create trigger expense_payments_guard_cash_account
before insert on public.expense_payments
for each row execute function public.guard_cash_account_movement();

create or replace function public.guard_cash_account_identity()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Cash accounts are historical financial records and cannot be deleted'
      using errcode = '23514';
  end if;
  if new.organization_id is distinct from old.organization_id
     or new.name is distinct from old.name
     or new.account_type is distinct from old.account_type
     or new.currency is distinct from old.currency
     or new.opening_balance_minor is distinct from old.opening_balance_minor
     or new.opening_balance_date is distinct from old.opening_balance_date
     or new.created_by is distinct from old.created_by
     or new.created_at is distinct from old.created_at then
    raise exception 'Cash account identity and opening balance are immutable'
      using errcode = '23514';
  end if;
  if old.status = 'archived' and (
    new.status is distinct from old.status
    or new.archived_by is distinct from old.archived_by
    or new.archived_at is distinct from old.archived_at
  ) then
    raise exception 'Archived cash accounts cannot be reactivated or altered'
      using errcode = '23514';
  end if;
  if new.status is distinct from old.status and (
    old.status <> 'active' or new.status <> 'archived'
    or new.archived_by is distinct from auth.uid()
    or new.archived_at is null
    or not public.can_manage_org(old.organization_id)
  ) then
    raise exception 'Only a manager can archive an active cash account'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cash_account_identity() from public;
create trigger cash_accounts_guard_identity
before update or delete on public.cash_accounts
for each row execute function public.guard_cash_account_identity();

create or replace function public.create_cash_account(
  target_organization_id uuid,
  target_name text,
  target_account_type text,
  target_currency varchar,
  target_opening_balance_minor bigint,
  target_opening_balance_date date
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  new_account_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to create a cash account' using errcode = '42501';
  end if;
  if target_name is null or char_length(trim(target_name)) not between 2 and 120
     or target_account_type not in ('cash', 'bank', 'mobile_money', 'card_clearing', 'other')
     or target_currency is null or upper(target_currency) !~ '^[A-Z]{3}$'
     or target_opening_balance_minor is null
     or target_opening_balance_minor not between -9007199254740991 and 9007199254740991
     or target_opening_balance_date is null or target_opening_balance_date > current_date then
    raise exception 'Invalid cash account details' using errcode = '22023';
  end if;

  insert into public.cash_accounts (
    organization_id, name, account_type, currency,
    opening_balance_minor, opening_balance_date, created_by
  ) values (
    target_organization_id, trim(target_name), target_account_type, upper(target_currency),
    target_opening_balance_minor, target_opening_balance_date, actor_id
  ) returning id into new_account_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'cash_account.created', 'cash_account', new_account_id,
    jsonb_build_object(
      'account_type', target_account_type,
      'currency', upper(target_currency),
      'opening_balance_date', target_opening_balance_date
    )
  );
  return new_account_id;
end;
$$;
revoke all on function public.create_cash_account(uuid, text, text, varchar, bigint, date) from public;
grant execute on function public.create_cash_account(uuid, text, text, varchar, bigint, date) to authenticated;

create or replace function public.archive_cash_account(
  target_organization_id uuid,
  target_account_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  account_row public.cash_accounts%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to archive a cash account' using errcode = '42501';
  end if;
  select * into account_row
  from public.cash_accounts
  where id = target_account_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Cash account not found' using errcode = 'P0002';
  end if;
  if account_row.status = 'archived' then
    return;
  end if;

  update public.cash_accounts
  set status = 'archived', archived_by = auth.uid(), archived_at = now()
  where id = target_account_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'cash_account.archived', 'cash_account', target_account_id,
    jsonb_build_object('currency', account_row.currency, 'account_type', account_row.account_type)
  );
end;
$$;
revoke all on function public.archive_cash_account(uuid, uuid) from public;
grant execute on function public.archive_cash_account(uuid, uuid) to authenticated;

create table public.cash_transfers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  source_account_id uuid not null,
  destination_account_id uuid not null,
  amount_minor bigint not null,
  currency varchar(3) not null,
  transfer_date date not null,
  reference text,
  notes text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint cash_transfers_source_account_fk
    foreign key (source_account_id, organization_id, currency)
    references public.cash_accounts(id, organization_id, currency) on delete restrict,
  constraint cash_transfers_destination_account_fk
    foreign key (destination_account_id, organization_id, currency)
    references public.cash_accounts(id, organization_id, currency) on delete restrict,
  constraint cash_transfers_distinct_accounts check (source_account_id <> destination_account_id),
  constraint cash_transfers_amount check (amount_minor > 0),
  constraint cash_transfers_currency check (currency ~ '^[A-Z]{3}$'),
  constraint cash_transfers_reference check (reference is null or char_length(reference) <= 160),
  constraint cash_transfers_notes check (notes is null or char_length(notes) <= 2000)
);
create index cash_transfers_source_idx on public.cash_transfers (source_account_id, transfer_date desc);
create index cash_transfers_destination_idx on public.cash_transfers (destination_account_id, transfer_date desc);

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

  -- Lock both account rows in a deterministic order to avoid reciprocal-transfer deadlocks.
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

create or replace function public.guard_cash_transfer_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op <> 'INSERT' then
    raise exception 'Cash transfers are immutable financial records'
      using errcode = '23514';
  end if;
  if not public.can_manage_org(new.organization_id) then
    raise exception 'A manager role is required to record a cash transfer'
      using errcode = '42501';
  end if;
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id, auth.uid(), 'cash_transfer.recorded', 'cash_transfer', new.id,
    jsonb_build_object(
      'source_account_id', new.source_account_id,
      'destination_account_id', new.destination_account_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency
    )
  );
  return new;
end;
$$;
revoke all on function public.guard_cash_transfer_immutable() from public;
create trigger cash_transfers_guard_immutable
before insert or update or delete on public.cash_transfers
for each row execute function public.guard_cash_transfer_immutable();

alter table public.cash_accounts enable row level security;
alter table public.cash_transfers enable row level security;
grant select on public.cash_accounts, public.cash_transfers to authenticated;

create policy cash_accounts_select_managers on public.cash_accounts
for select to authenticated using (public.can_manage_org(organization_id));
create policy cash_transfers_select_managers on public.cash_transfers
for select to authenticated using (public.can_manage_org(organization_id));

-- This view intentionally exposes balances only to managers. It derives them from
-- the existing append-only source ledgers; it never stores or double-counts balances.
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

grant select on public.cash_account_balances to authenticated;


-- Account-aware expense payment RPC. The original RPC remains available for legacy,
-- unattributed movements; new workspace flows should call this explicit variant.
create or replace function public.record_expense_payment_with_account(
  target_organization_id uuid,
  target_expense_id uuid,
  target_amount_minor bigint,
  target_payment_date date,
  target_method text,
  target_account_id uuid,
  target_reference text default null,
  target_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  expense_row public.expenses%rowtype;
  paid_total numeric;
  payment_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to record outgoing payments' using errcode = '42501';
  end if;
  if target_amount_minor is null or target_amount_minor <= 0
     or target_amount_minor > 9007199254740991
     or target_payment_date is null
     or target_method not in ('cash', 'bank_transfer', 'mobile_money', 'card', 'cheque', 'other')
     or target_account_id is null
     or (target_reference is not null and char_length(target_reference) > 160)
     or (target_notes is not null and char_length(target_notes) > 2000) then
    raise exception 'Invalid expense payment details or missing cash account' using errcode = '22023';
  end if;

  select * into expense_row
  from public.expenses
  where id = target_expense_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Expense not found' using errcode = 'P0002';
  end if;
  if expense_row.status not in ('approved', 'partially_paid') then
    raise exception 'Only approved expenses with an outstanding balance can be paid' using errcode = '23514';
  end if;

  select coalesce(sum(p.amount_minor), 0) into paid_total
  from public.expense_payments p where p.expense_id = target_expense_id;
  if paid_total + target_amount_minor > expense_row.total_minor then
    raise exception 'Payment exceeds the outstanding expense balance' using errcode = '23514';
  end if;

  insert into public.expense_payments (
    organization_id, expense_id, amount_minor, currency, payment_date,
    method, reference, notes, recorded_by, account_id
  ) values (
    target_organization_id, target_expense_id, target_amount_minor, expense_row.currency,
    target_payment_date, target_method, target_reference, target_notes, auth.uid(), target_account_id
  ) returning id into payment_id;

  update public.expenses
  set status = case when paid_total + target_amount_minor = expense_row.total_minor
                    then 'paid' else 'partially_paid' end
  where id = target_expense_id;
  return payment_id;
end;
$$;
revoke all on function public.record_expense_payment_with_account(uuid, uuid, bigint, date, text, uuid, text, text) from public;
grant execute on function public.record_expense_payment_with_account(uuid, uuid, bigint, date, text, uuid, text, text) to authenticated;


-- Unified read model for the treasury activity feed. It is a view over source
-- ledgers, not another writable or duplicative financial journal.
create or replace view public.cash_account_movements
with (security_barrier = true)
as
select
  a.organization_id,
  a.id as account_id,
  p.id as movement_id,
  p.payment_date as movement_date,
  'receipt'::text as movement_type,
  'in'::text as direction,
  p.amount_minor::numeric as amount_minor,
  p.currency,
  'sales_payment'::text as source_type,
  p.sales_document_id as source_id,
  'Encaissement ' || d.document_number as description,
  p.reference,
  p.created_at
from public.sales_payments p
join public.cash_accounts a on a.id = p.account_id
join public.sales_documents d on d.id = p.sales_document_id and d.organization_id = p.organization_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id,
  a.id,
  r.id,
  r.refund_date,
  'refund'::text,
  'out'::text,
  r.amount_minor::numeric,
  r.currency,
  'sales_refund'::text,
  r.sales_document_id,
  'Remboursement ' || d.document_number,
  r.reference,
  r.created_at
from public.sales_refunds r
join public.cash_accounts a on a.id = r.account_id
join public.sales_documents d on d.id = r.sales_document_id and d.organization_id = r.organization_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id,
  a.id,
  p.id,
  p.payment_date,
  'expense_payment'::text,
  'out'::text,
  p.amount_minor::numeric,
  p.currency,
  'expense_payment'::text,
  p.expense_id,
  'Décaissement ' || e.expense_number,
  p.reference,
  p.created_at
from public.expense_payments p
join public.cash_accounts a on a.id = p.account_id
join public.expenses e on e.id = p.expense_id and e.organization_id = p.organization_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id,
  a.id,
  t.id,
  t.transfer_date,
  'transfer_out'::text,
  'out'::text,
  t.amount_minor::numeric,
  t.currency,
  'cash_transfer'::text,
  t.id,
  'Transfert vers ' || destination.name,
  t.reference,
  t.created_at
from public.cash_transfers t
join public.cash_accounts a on a.id = t.source_account_id
join public.cash_accounts destination on destination.id = t.destination_account_id
where public.can_manage_org(a.organization_id)
union all
select
  a.organization_id,
  a.id,
  t.id,
  t.transfer_date,
  'transfer_in'::text,
  'in'::text,
  t.amount_minor::numeric,
  t.currency,
  'cash_transfer'::text,
  t.id,
  'Transfert depuis ' || source.name,
  t.reference,
  t.created_at
from public.cash_transfers t
join public.cash_accounts a on a.id = t.destination_account_id
join public.cash_accounts source on source.id = t.source_account_id
where public.can_manage_org(a.organization_id);

grant select on public.cash_account_movements to authenticated;


-- Extend the source-ledger audit payloads so the account attribution is independently
-- visible in the immutable audit trail, not only in the current source row.
create or replace function public.audit_sales_payment_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id, auth.uid(), 'payment.recorded', 'sales_payment', new.id,
    jsonb_build_object(
      'sales_document_id', new.sales_document_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency,
      'method', new.method,
      'account_id', new.account_id
    )
  );
  return new;
end;
$$;
revoke all on function public.audit_sales_payment_insert() from public;

create or replace function public.audit_sales_refund_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id, auth.uid(), 'refund.recorded', 'sales_refund', new.id,
    jsonb_build_object(
      'sales_document_id', new.sales_document_id,
      'credit_note_id', new.credit_note_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency,
      'method', new.method,
      'account_id', new.account_id
    )
  );
  return new;
end;
$$;
revoke all on function public.audit_sales_refund_insert() from public;

create or replace function public.audit_expense_payment()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id, auth.uid(), 'expense.payment_recorded', 'expense_payment', new.id,
    jsonb_build_object(
      'expense_id', new.expense_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency,
      'method', new.method,
      'account_id', new.account_id
    )
  );
  return new;
end;
$$;
revoke all on function public.audit_expense_payment() from public;
