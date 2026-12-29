-- Aggregate the six-month dashboard chart in PostgreSQL instead of issuing
-- six independent exact-count requests from the workspace page.
-- SECURITY INVOKER preserves the caller's normal organization RLS policies.
create or replace function public.get_organization_monthly_document_activity(
  p_organization_id uuid,
  p_from date,
  p_to date
)
returns table(month_start date, document_count bigint)
language sql
stable
security invoker
set search_path = pg_catalog, public
as $$
  with months as (
    select pg_catalog.generate_series(
      pg_catalog.date_trunc('month', p_from::timestamp),
      pg_catalog.date_trunc('month', (p_to - 1)::timestamp),
      interval '1 month'
    )::date as month_start
  ),
  activity as (
    select
      pg_catalog.date_trunc('month', sd.created_at at time zone 'UTC')::date as month_start,
      pg_catalog.count(*) as document_count
    from public.sales_documents sd
    where sd.organization_id = p_organization_id
      and sd.created_at >= (p_from::timestamp at time zone 'UTC')
      and sd.created_at < (p_to::timestamp at time zone 'UTC')
    group by 1
  )
  select months.month_start, pg_catalog.coalesce(activity.document_count, 0)
  from months
  left join activity using (month_start)
  order by months.month_start;
$$;

revoke all on function public.get_organization_monthly_document_activity(uuid, date, date) from public, anon;
grant execute on function public.get_organization_monthly_document_activity(uuid, date, date) to authenticated;
