-- Evaluate stable request identity/settings once per statement instead of once per row.
-- This preserves each policy's roles, command, permissive mode and predicate semantics.
-- Supabase recommends scalar subqueries for auth/current_setting calls in RLS predicates:
-- https://supabase.com/docs/guides/database/postgres/row-level-security#call-functions-with-select
do $$
declare
  policy_row record;
  using_expression text;
  check_expression text;
  alter_statement text;
begin
  for policy_row in
    select schemaname, tablename, policyname, qual, with_check
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and (
        coalesce(qual, '') ~* 'auth\.uid\s*\(\s*\)'
        or coalesce(with_check, '') ~* 'auth\.uid\s*\(\s*\)'
        or coalesce(qual, '') ~* 'current_setting\s*\('
        or coalesce(with_check, '') ~* 'current_setting\s*\('
      )
  loop
    using_expression := policy_row.qual;
    check_expression := policy_row.with_check;

    if using_expression is not null then
      using_expression := replace(using_expression, '( SELECT auth.uid() AS uid)', '__PACTORA_UID_SCALAR__');
      using_expression := regexp_replace(using_expression, 'auth\.uid\s*\(\s*\)', '(select auth.uid())', 'gi');
      using_expression := replace(using_expression, '__PACTORA_UID_SCALAR__', '( SELECT auth.uid() AS uid)');
      using_expression := regexp_replace(using_expression, '\(\s*SELECT\s+current_setting\(([^()]*)\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)', '__PACTORA_SETTING__(\1)', 'gi');
      using_expression := regexp_replace(using_expression, 'current_setting\(([^()]*)\)', '(select current_setting(\1))', 'gi');
      using_expression := regexp_replace(using_expression, '__PACTORA_SETTING__\(([^()]*)\)', '( SELECT current_setting(\1) )', 'gi');
    end if;

    if check_expression is not null then
      check_expression := replace(check_expression, '( SELECT auth.uid() AS uid)', '__PACTORA_UID_SCALAR__');
      check_expression := regexp_replace(check_expression, 'auth\.uid\s*\(\s*\)', '(select auth.uid())', 'gi');
      check_expression := replace(check_expression, '__PACTORA_UID_SCALAR__', '( SELECT auth.uid() AS uid)');
      check_expression := regexp_replace(check_expression, '\(\s*SELECT\s+current_setting\(([^()]*)\)(\s+AS\s+[a-z_][a-z0-9_]*)?\s*\)', '__PACTORA_SETTING__(\1)', 'gi');
      check_expression := regexp_replace(check_expression, 'current_setting\(([^()]*)\)', '(select current_setting(\1))', 'gi');
      check_expression := regexp_replace(check_expression, '__PACTORA_SETTING__\(([^()]*)\)', '( SELECT current_setting(\1) )', 'gi');
    end if;

    alter_statement := format(
      'ALTER POLICY %I ON %I.%I',
      policy_row.policyname,
      policy_row.schemaname,
      policy_row.tablename
    );
    if using_expression is not null then
      alter_statement := alter_statement || format(' USING (%s)', using_expression);
    end if;
    if check_expression is not null then
      alter_statement := alter_statement || format(' WITH CHECK (%s)', check_expression);
    end if;

    execute alter_statement;
  end loop;
end
$$;
