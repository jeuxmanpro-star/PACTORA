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
  with valid_range as (
    select p_from as from_date, p_to as to_date
    where p_from is not null
      and p_to is not null
      and p_to > p_from
      and p_to <= (p_from + interval '13 months')::date
  ),
  months as (
    select pg_catalog.generate_series(
      pg_catalog.date_trunc('month', valid_range.from_date::timestamp),
      pg_catalog.date_trunc('month', (valid_range.to_date - 1)::timestamp),
      interval '1 month'
    )::date as month_start
    from valid_range
  ),
  activity as (
    select
      pg_catalog.date_trunc('month', sd.created_at at time zone 'UTC')::date as month_start,
      pg_catalog.count(*) as document_count
    from public.sales_documents sd
    cross join valid_range
    where sd.organization_id = p_organization_id
      and sd.created_at >= (valid_range.from_date::timestamp at time zone 'UTC')
      and sd.created_at < (valid_range.to_date::timestamp at time zone 'UTC')
    group by 1
  )
  select months.month_start, coalesce(activity.document_count, 0)
  from months
  left join activity using (month_start)
  order by months.month_start;
$$;

revoke all on function public.get_organization_monthly_document_activity(uuid, date, date) from public, anon;
grant execute on function public.get_organization_monthly_document_activity(uuid, date, date) to authenticated;
