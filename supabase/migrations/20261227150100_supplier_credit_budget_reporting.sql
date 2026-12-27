-- Preserve gross purchase-order commitments and report supplier credits separately.
-- Allocate linked supplier invoices proportionally across purchase-order line categories.
-- This prevents double counting even when a PO contains several catalogue categories.
create or replace view public.expense_budget_performance
with (security_invoker = true)
as
with po_category_base as (
 select po.organization_id,po.currency,po.issue_date,po.id as purchase_order_id,
  coalesce(case when i.category in ('rent','utilities','payroll','transport','supplies','equipment','marketing','telecom','taxes','insurance','maintenance','professional_services','other') then i.category end,'other') as category,
  sum(pol.line_total_minor)::bigint as ordered_minor
 from public.purchase_orders po
 join public.purchase_order_lines pol on pol.purchase_order_id=po.id and pol.organization_id=po.organization_id
 left join public.procurement_items i on i.id=pol.procurement_item_id and i.organization_id=pol.organization_id
 where po.status in ('approved','issued','partially_received','received')
 group by po.organization_id,po.currency,po.issue_date,po.id,i.category
),
po_categories as (
 select p.*,sum(p.ordered_minor) over(partition by p.organization_id,p.purchase_order_id) as order_total_minor from po_category_base p
),
po_remaining as (
 select p.organization_id,p.currency,p.issue_date,p.category,
  greatest(p.ordered_minor-floor(coalesce((select sum(e.total_minor)::numeric from public.expenses e where e.organization_id=p.organization_id and e.purchase_order_id=p.purchase_order_id and e.currency=p.currency and e.status in ('approved','partially_paid','paid')),0)*p.ordered_minor/nullif(p.order_total_minor,0))::bigint,0)::bigint as remaining_minor
 from po_categories p
),
po_totals as (
 select organization_id,currency,issue_date,category,sum(remaining_minor)::bigint as total_minor from po_remaining group by organization_id,currency,issue_date,category
)
select b.id as budget_id,b.organization_id,b.name as budget_name,b.period_start,b.period_end,b.currency,b.status as budget_status,
 l.category,l.amount_minor as budgeted_minor,
 (coalesce(ec.total_minor,0)+coalesce(pc.total_minor,0))::bigint as committed_minor,
 coalesce(paid.total_minor,0)::bigint as paid_cash_minor,
 (l.amount_minor-coalesce(ec.total_minor,0)-coalesce(pc.total_minor,0)+coalesce(credits.total_minor,0))::bigint as remaining_minor,
 coalesce(pc.total_minor,0)::bigint as purchase_order_committed_minor,
 coalesce(ec.total_minor,0)::bigint as expense_committed_minor,
 coalesce(credits.total_minor, 0)::bigint as credited_minor
from public.expense_budgets b join public.expense_budget_lines l on l.budget_id=b.id
left join lateral (
 select sum(e.total_minor)::bigint as total_minor from public.expenses e
 where e.organization_id=b.organization_id and e.currency=b.currency and e.category=l.category
 and e.issue_date between b.period_start and b.period_end and e.status in ('approved','partially_paid','paid') and e.purchase_order_id is null
) ec on true
left join lateral (
 select sum(p.total_minor)::bigint as total_minor from po_totals p
 where p.organization_id=b.organization_id and p.currency=b.currency and p.category=l.category and p.issue_date between b.period_start and b.period_end
) pc on true
left join lateral (
 select sum(ep.amount_minor)::bigint as total_minor from public.expense_payments ep join public.expenses e on e.id=ep.expense_id
 where e.organization_id=b.organization_id and e.currency=b.currency and e.category=l.category and ep.payment_date between b.period_start and b.period_end
) paid on true
left join lateral (
 select sum(a.amount_minor)::bigint as total_minor
 from public.supplier_credit_note_allocations a
 join public.expenses e on e.id=a.expense_id and e.organization_id=a.organization_id
 where e.organization_id=b.organization_id and e.currency=b.currency
 and e.category=l.category and e.issue_date between b.period_start and b.period_end
) credits on true;

create or replace view public.expense_budget_purchase_order_detail
with (security_invoker = true)
as
with line_categories as (
 select po.organization_id,po.id as purchase_order_id,po.order_number,po.description,po.status,po.currency,po.issue_date,po.expected_date,
  coalesce(case when i.category in ('rent','utilities','payroll','transport','supplies','equipment','marketing','telecom','taxes','insurance','maintenance','professional_services','other') then i.category end,'other') as category,
  pol.description as line_description,pol.line_total_minor,pol.procurement_item_id,pol.unit_of_measure,
  sum(pol.line_total_minor) over(partition by po.organization_id,po.id) as order_total_minor
 from public.purchase_orders po join public.purchase_order_lines pol on pol.purchase_order_id=po.id and pol.organization_id=po.organization_id
 left join public.procurement_items i on i.id=pol.procurement_item_id and i.organization_id=pol.organization_id
 where po.status in ('approved','issued','partially_received','received')
)
select lc.organization_id,lc.purchase_order_id,lc.order_number,lc.description,lc.status,lc.currency,lc.issue_date,lc.expected_date,lc.category,
 lc.line_description,lc.line_total_minor,lc.procurement_item_id,lc.unit_of_measure,
 floor(coalesce((select sum(e.total_minor)::numeric from public.expenses e where e.organization_id=lc.organization_id and e.purchase_order_id=lc.purchase_order_id and e.currency=lc.currency and e.status in ('approved','partially_paid','paid')),0)*lc.line_total_minor/nullif(lc.order_total_minor,0))::bigint as invoiced_minor
from line_categories lc;
grant select on public.expense_budget_performance,public.expense_budget_purchase_order_detail to authenticated;
