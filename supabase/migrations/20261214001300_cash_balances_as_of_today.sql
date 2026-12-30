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
