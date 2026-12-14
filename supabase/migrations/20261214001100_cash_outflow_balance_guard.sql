-- Enforce cash availability for every account-attributed outflow.
-- All account movements and transfers serialize on the cash_accounts row.
-- Availability is evaluated at the movement date, never against future receipts.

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

-- Replace the original validation-only guard with a serialized balance guard.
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
  target_amount numeric;
  available_balance numeric;
  account_row public.cash_accounts%rowtype;
  date_field text;
  is_outflow boolean;
begin
  if movement ->> 'account_id' is null then
    return new;
  end if;

  target_account_id := (movement ->> 'account_id')::uuid;
  target_organization_id := (movement ->> 'organization_id')::uuid;
  target_currency := movement ->> 'currency';
  target_amount := (movement ->> 'amount_minor')::numeric;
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
  is_outflow := tg_table_name in ('sales_refunds', 'expense_payments');

  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to attribute a cash movement'
      using errcode = '42501';
  end if;

  -- FOR UPDATE is intentional: concurrent refunds/payments against one account
  -- must not both spend the same available balance.
  select * into account_row
  from public.cash_accounts a
  where a.id = target_account_id
    and a.organization_id = target_organization_id
    and a.currency = target_currency
  for update;

  if not found or account_row.status <> 'active' then
    raise exception 'An active cash account in the same organization and currency is required'
      using errcode = '23514';
  end if;
  if target_date < account_row.opening_balance_date then
    raise exception 'Cash movement date cannot precede the account opening balance date'
      using errcode = '23514';
  end if;

  if is_outflow then
    available_balance := public.cash_account_available_balance(target_account_id, target_date);
    if available_balance < target_amount then
      raise exception 'Cash outflow exceeds the available account balance on the movement date'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cash_account_movement() from public;

-- Historical attribution of an already-recorded outflow must obey the same
-- balance rule. The account lock serializes it with transfers and new movements.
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
  available_balance numeric;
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

  if target_source_type in ('sales_refund', 'expense_payment') then
    available_balance := public.cash_account_available_balance(target_account_id, source_date);
    if available_balance < source_amount then
      raise exception 'Historical cash outflow exceeds the available account balance on its movement date'
        using errcode = '23514';
    end if;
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


-- Internal transfers are posted cash outflows from the source account.
-- Enforce the date-aware balance invariant at the database boundary.
create or replace function public.guard_cash_transfer_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  source_row public.cash_accounts%rowtype;
  destination_row public.cash_accounts%rowtype;
  available_balance numeric;
begin
  if tg_op <> 'INSERT' then
    raise exception 'Cash transfers are immutable financial records' using errcode = '23514';
  end if;
  if auth.uid() is null or not public.can_manage_org(new.organization_id) then
    raise exception 'A manager role is required to record a cash transfer' using errcode = '42501';
  end if;
  if new.transfer_date > current_date then
    raise exception 'A posted cash transfer cannot have a future value date' using errcode = '22023';
  end if;
  perform a.id
  from public.cash_accounts a
  where a.organization_id = new.organization_id
    and a.id in (new.source_account_id, new.destination_account_id)
  order by a.id
  for update;
  select * into source_row from public.cash_accounts a
  where a.id = new.source_account_id and a.organization_id = new.organization_id and a.currency = new.currency;
  select * into destination_row from public.cash_accounts a
  where a.id = new.destination_account_id and a.organization_id = new.organization_id and a.currency = new.currency;
  if source_row.id is null or destination_row.id is null
     or source_row.status <> 'active' or destination_row.status <> 'active' then
    raise exception 'Both transfer accounts must be active and share organization and currency' using errcode = '23514';
  end if;
  if new.transfer_date < source_row.opening_balance_date
     or new.transfer_date < destination_row.opening_balance_date then
    raise exception 'Transfer date cannot precede either account opening date' using errcode = '23514';
  end if;
  available_balance := public.cash_account_available_balance(new.source_account_id, new.transfer_date);
  if available_balance < new.amount_minor then
    raise exception 'Cash transfer exceeds the available source balance on the transfer date' using errcode = '23514';
  end if;
  if new.recorded_by is distinct from auth.uid() then
    raise exception 'Cash transfer recorder must match the authenticated user' using errcode = '42501';
  end if;
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id, auth.uid(), 'cash_transfer.recorded', 'cash_transfer', new.id,
    jsonb_build_object(
      'source_account_id', new.source_account_id,
      'destination_account_id', new.destination_account_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency,
      'transfer_date', new.transfer_date
    )
  );
  return new;
end;
$$;
revoke all on function public.guard_cash_transfer_immutable() from public;
