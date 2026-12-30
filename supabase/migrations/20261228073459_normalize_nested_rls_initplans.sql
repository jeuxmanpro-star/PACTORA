-- Normalize auth/current_setting initPlans that were already wrapped before
-- the cache migration wrapped the full policy expression again.
do $migration$
declare
  policy_row record;
  new_qual text;
  new_check text;
  statement text;
  nested_uid_pattern constant text :=
    '\(\s*SELECT\s+\(\s*SELECT\s+auth\.uid\(\)(\s+AS\s+uid)?\s*\)(\s+AS\s+uid)?\s*\)';
  nested_setting_pattern constant text :=
    '\(\s*SELECT\s+\(\s*SELECT\s+current_setting\(([^()]*)\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)';
begin
  for policy_row in
    select schemaname, tablename, policyname, qual, with_check
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and (
        coalesce(qual, '') ~* nested_uid_pattern
        or coalesce(with_check, '') ~* nested_uid_pattern
        or coalesce(qual, '') ~* nested_setting_pattern
        or coalesce(with_check, '') ~* nested_setting_pattern
      )
  loop
    new_qual := policy_row.qual;
    new_check := policy_row.with_check;

    while new_qual is not null and new_qual ~* nested_uid_pattern loop
      new_qual := regexp_replace(new_qual, nested_uid_pattern, '(select auth.uid())', 'gi');
    end loop;
    while new_check is not null and new_check ~* nested_uid_pattern loop
      new_check := regexp_replace(new_check, nested_uid_pattern, '(select auth.uid())', 'gi');
    end loop;
    while new_qual is not null and new_qual ~* nested_setting_pattern loop
      new_qual := regexp_replace(new_qual, nested_setting_pattern, '(select current_setting(\1))', 'gi');
    end loop;
    while new_check is not null and new_check ~* nested_setting_pattern loop
      new_check := regexp_replace(new_check, nested_setting_pattern, '(select current_setting(\1))', 'gi');
    end loop;

    statement := format('ALTER POLICY %I ON %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
    if new_qual is not null then statement := statement || format(' USING (%s)', new_qual); end if;
    if new_check is not null then statement := statement || format(' WITH CHECK (%s)', new_check); end if;
    execute statement;
  end loop;
end;
$migration$;
