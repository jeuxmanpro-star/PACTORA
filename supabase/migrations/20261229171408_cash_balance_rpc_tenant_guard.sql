-- A SECURITY DEFINER RPC must not bypass the manager-only cash-account boundary.
-- Keep direct RPC access for authenticated clients, but enforce the same
-- organization authorization as public.cash_account_balances.
-- Historical balances must also exclude an opening balance before its value date.

create or replace function public.cash_account_available_balance(
  target_account_id uuid,
  target_as_of_date date
)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_organization_id uuid;
  v_balance numeric;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if target_account_id is null or target_as_of_date is null then
    raise exception 'A cash account and balance date are required' using errcode = '22023';
  end if;

  select a.organization_id
    into v_organization_id
  from public.cash_accounts a
  where a.id = target_account_id;

  if not found or not public.can_manage_org(v_organization_id) then
    raise exception 'Cash account not found or access denied' using errcode = '42501';
  end if;

  select
    case
      when target_as_of_date >= a.opening_balance_date
        then a.opening_balance_minor::numeric
      else 0::numeric
    end + coalesce(sum(m.delta_minor), 0::numeric)
    into v_balance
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
    join public.sales_payments p
      on a.source_type = 'sales_payment' and p.id = a.source_id
    where p.account_id is null
    union all
    select a.account_id, r.refund_date, -r.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.sales_refunds r
      on a.source_type = 'sales_refund' and r.id = a.source_id
    where r.account_id is null
    union all
    select a.account_id, p.payment_date, -p.amount_minor::numeric
    from public.cash_movement_attributions a
    join public.expense_payments p
      on a.source_type = 'expense_payment' and p.id = a.source_id
    where p.account_id is null
    union all
    select sr.account_id, sr.received_on, sr.amount_minor::numeric
    from public.supplier_refunds sr
  ) m
    on m.account_id = a.id
   and m.movement_date <= target_as_of_date
  where a.id = target_account_id
    and a.organization_id = v_organization_id
  group by a.id, a.opening_balance_minor, a.opening_balance_date;

  return v_balance;
end;
$function$;

revoke execute on function public.cash_account_available_balance(uuid, date) from public, anon;
grant execute on function public.cash_account_available_balance(uuid, date) to authenticated;
