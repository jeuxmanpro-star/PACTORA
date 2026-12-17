-- Supplier credits reduce net budget consumption but never masquerade as cash paid.
-- Preserve the gross commitment and expose credited_minor as a separate measure.

create or replace view public.expense_budget_performance
with (security_invoker = true)
as
select
  b.id as budget_id,
  b.organization_id,
  b.name as budget_name,
  b.period_start,
  b.period_end,
  b.currency,
  b.status as budget_status,
  l.category,
  l.amount_minor as budgeted_minor,
  coalesce(committed.total_minor, 0)::bigint as committed_minor,
  coalesce(paid.total_minor, 0)::bigint as paid_cash_minor,
  (l.amount_minor - coalesce(committed.total_minor, 0) + coalesce(credits.total_minor, 0))::bigint as remaining_minor,
  coalesce(credits.total_minor, 0)::bigint as credited_minor
from public.expense_budgets b
join public.expense_budget_lines l on l.budget_id = b.id
left join lateral (
  select sum(e.total_minor)::bigint as total_minor
  from public.expenses e
  where e.organization_id = b.organization_id
    and e.currency = b.currency
    and e.category = l.category
    and e.issue_date between b.period_start and b.period_end
    and e.status in ('approved', 'partially_paid', 'paid')
) committed on true
left join lateral (
  select sum(p.amount_minor)::bigint as total_minor
  from public.expense_payments p
  join public.expenses e on e.id = p.expense_id
  where e.organization_id = b.organization_id
    and e.currency = b.currency
    and e.category = l.category
    and e.issue_date between b.period_start and b.period_end
    and p.payment_date between b.period_start and b.period_end
) paid on true
left join lateral (
  select sum(a.amount_minor)::bigint as total_minor
  from public.supplier_credit_note_allocations a
  join public.expenses e on e.id = a.expense_id and e.organization_id = a.organization_id
  where e.organization_id = b.organization_id
    and e.currency = b.currency
    and e.category = l.category
    and e.issue_date between b.period_start and b.period_end
) credits on true;

grant select on public.expense_budget_performance to authenticated;
