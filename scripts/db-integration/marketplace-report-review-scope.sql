\set ON_ERROR_STOP on

-- A report about a review must reference a review of the same package.
-- Keep this relationship explicit and qualified to avoid inner-scope tautologies.
do $test$
declare
  report_policy text;
begin
  select with_check into report_policy
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and tablename = 'marketplace_pact_reports'
    and policyname = 'marketplace_pact_reports_submit';

  if report_policy is null then
    raise exception 'Marketplace report submission policy is missing';
  end if;

  if position('r.package_id = marketplace_pact_reports.package_id' in report_policy) = 0 then
    raise exception 'Marketplace report policy does not bind the review to the reported package: %', report_policy;
  end if;

  if position('r.package_id = r.package_id' in report_policy) > 0 then
    raise exception 'Marketplace report policy contains a tautological review/package comparison';
  end if;
end;
$test$;
