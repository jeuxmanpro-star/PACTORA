-- Preserve the report's package/review relationship.
-- The original unqualified package_id inside the review subquery resolved to r.package_id,
-- making the comparison tautological and allowing a report to reference a review
-- belonging to a different package.
drop policy if exists marketplace_pact_reports_submit on public.marketplace_pact_reports;

create policy marketplace_pact_reports_submit
on public.marketplace_pact_reports
for insert
to authenticated
with check (
  reporter_user_id = (select auth.uid())
  and exists (
    select 1
    from public.marketplace_pact_packages p
    where p.id = marketplace_pact_reports.package_id
      and p.status = 'published'
      and p.publisher_user_id <> (select auth.uid())
  )
  and (
    review_id is null
    or exists (
      select 1
      from public.marketplace_pact_reviews r
      where r.id = marketplace_pact_reports.review_id
        and r.package_id = marketplace_pact_reports.package_id
        and r.status = 'published'
        and r.reviewer_user_id <> (select auth.uid())
    )
  )
);
