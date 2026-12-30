-- Cache request-context helpers in RLS policies at statement scope.
-- Supabase's auth_rls_initplan advisor flagged 74 policies; all direct auth.uid()
-- and current_setting() calls are now wrapped in scalar SELECT subqueries.
-- This changes evaluation frequency, not the predicates or access semantics.
do $migration$
declare
  policy_row record;
  new_qual text;
  new_check text;
  statement text;
begin
  for policy_row in
    select schemaname, tablename, policyname, qual, with_check
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and (
        regexp_replace(coalesce(qual, ''), '\(\s*SELECT\s+auth\.uid\(\)(\s+AS\s+uid)?\s*\)', '', 'gi') ~* 'auth\.uid\s*\('
        or regexp_replace(coalesce(with_check, ''), '\(\s*SELECT\s+auth\.uid\(\)(\s+AS\s+uid)?\s*\)', '', 'gi') ~* 'auth\.uid\s*\('
        or regexp_replace(coalesce(qual, ''), '\(\s*SELECT\s+current_setting\([^)]*\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)', '', 'gi') ~* 'current_setting\s*\('
        or regexp_replace(coalesce(with_check, ''), '\(\s*SELECT\s+current_setting\([^)]*\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)', '', 'gi') ~* 'current_setting\s*\('
      )
  loop
    new_qual := case when policy_row.qual is null then null else regexp_replace(policy_row.qual, 'auth\.uid\(\)', '(select auth.uid())', 'gi') end;
    new_check := case when policy_row.with_check is null then null else regexp_replace(policy_row.with_check, 'auth\.uid\(\)', '(select auth.uid())', 'gi') end;
    new_qual := case when new_qual is null then null else regexp_replace(new_qual, 'current_setting\(([^()]*)\)', '(select current_setting(\1))', 'gi') end;
    new_check := case when new_check is null then null else regexp_replace(new_check, 'current_setting\(([^()]*)\)', '(select current_setting(\1))', 'gi') end;

    statement := format('ALTER POLICY %I ON %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
    if new_qual is not null then statement := statement || format(' USING (%s)', new_qual); end if;
    if new_check is not null then statement := statement || format(' WITH CHECK (%s)', new_check); end if;
    execute statement;
  end loop;
end;
$migration$;
