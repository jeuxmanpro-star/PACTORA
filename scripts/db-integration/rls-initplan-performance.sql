\set ON_ERROR_STOP on

-- Stable auth and request settings must be evaluated through statement-level scalar subqueries.
-- This protects the performance fix from future policies that regress to per-row evaluation.
do $test$
declare
  offending_policy text;
begin
  select format('%I.%I (%I)', schemaname, tablename, policyname)
  into offending_policy
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and (
      regexp_replace(
        coalesce(qual, ''),
        '\(\s*SELECT\s+auth\.uid\(\)(\s+AS\s+uid)?\s*\)',
        '',
        'gi'
      ) ~* 'auth\.uid\s*\('
      or regexp_replace(
        coalesce(with_check, ''),
        '\(\s*SELECT\s+auth\.uid\(\)(\s+AS\s+uid)?\s*\)',
        '',
        'gi'
      ) ~* 'auth\.uid\s*\('
      or regexp_replace(
        coalesce(qual, ''),
        '\(\s*SELECT\s+current_setting\([^)]*\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)',
        '',
        'gi'
      ) ~* 'current_setting\s*\('
      or regexp_replace(
        coalesce(with_check, ''),
        '\(\s*SELECT\s+current_setting\([^)]*\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)',
        '',
        'gi'
      ) ~* 'current_setting\s*\('
    )
  limit 1;

  if offending_policy is not null then
    raise exception 'RLS policy still evaluates auth/current_setting per row: %', offending_policy;
  end if;
end;
$test$;
