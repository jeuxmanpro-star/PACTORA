\set ON_ERROR_STOP on

-- PostgreSQL ORs permissive policies. Multiple policies can be intentional when
-- they express distinct access paths, so only reject exact duplicate policy trees.
do $test$
declare
  duplicate_policy_group text;
begin
  select format('%I.%I / roles %s / %s', schemaname, tablename, roles, cmd)
  into duplicate_policy_group
  from (
    select schemaname, tablename, roles, cmd, qual, with_check, count(*) as policy_count
    from pg_catalog.pg_policies
    where schemaname = 'public' and permissive = 'PERMISSIVE'
    group by schemaname, tablename, roles, cmd, qual, with_check
    having count(*) > 1
  ) duplicate_groups
  limit 1;
  if duplicate_policy_group is not null then
    raise exception 'Exact duplicate permissive RLS policy trees remain: %', duplicate_policy_group;
  end if;
end;
$test$;


-- Avoid nested wrappers: they preserve semantics but add noise and can obscure
-- later policy review. One statement-level scalar wrapper is sufficient.
do $test$
declare
  nested_policy text;
  nested_uid_pattern constant text :=
    '\\(\\s*SELECT\\s+\\(\\s*SELECT\\s+auth\\.uid\\(\\)(\\s+AS\\s+uid)?\\s*\\)(\\s+AS\\s+uid)?\\s*\\)';
  nested_setting_pattern constant text :=
    '\\(\\s*SELECT\\s+\\(\\s*SELECT\\s+current_setting\\(([^()]*)\\)(\\s+AS\\s+[a-z_][a-z0-9_]*)?\\s*\\)(\\s+AS\\s+[a-z_][a-z0-9_]*)?\\s*\\)';
begin
  select format('%I.%I (%I)', schemaname, tablename, policyname)
  into nested_policy
  from pg_catalog.pg_policies
  where schemaname = 'public'
    and (
      coalesce(qual, '') ~* nested_uid_pattern
      or coalesce(with_check, '') ~* nested_uid_pattern
      or coalesce(qual, '') ~* nested_setting_pattern
      or coalesce(with_check, '') ~* nested_setting_pattern
    )
  limit 1;

  if nested_policy is not null then
    raise exception 'Nested auth/current_setting scalar wrappers remain in RLS policy: %', nested_policy;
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
