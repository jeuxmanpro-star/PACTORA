\set ON_ERROR_STOP on

-- Duplicate permissive policies for the same role and command are ORed by PostgreSQL.
-- Guard against redundant policy trees after consolidation.
do $test$
declare
  duplicate_policy_group text;
begin
  select format('%I.%I / role %I / %s (%s policies)', schemaname, tablename, role_name, cmd, policy_count)
  into duplicate_policy_group
  from (
    select p.schemaname, p.tablename, r.role_name, p.cmd, count(*) as policy_count
    from pg_catalog.pg_policies p
    cross join lateral unnest(p.roles) as r(role_name)
    where p.schemaname = 'public' and p.permissive = 'PERMISSIVE'
    group by p.schemaname, p.tablename, r.role_name, p.cmd
    having count(*) > 1
  ) duplicate_groups
  limit 1;
  if duplicate_policy_group is not null then
    raise exception 'Multiple permissive RLS policies remain: %', duplicate_policy_group;
  end if;
end;
$test$;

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
