-- Normalize auth/request-context wrappers after the broad RLS initplan pass.
-- The earlier migration can encounter policies that already contain one cached
-- helper call alongside a direct call. Collapse the resulting nested scalar
-- subqueries without changing the underlying predicates.
do $migration$
declare
  policy_row record;
  using_expression text;
  check_expression text;
  alter_statement text;
  nested_uid_pattern constant text :=
    '\\(\\s*SELECT\\s+\\(\\s*SELECT\\s+auth\\.uid\\(\\)(\\s+AS\\s+uid)?\\s*\\)(\\s+AS\\s+uid)?\\s*\\)';
  nested_setting_pattern constant text :=
    '\\(\\s*SELECT\\s+\\(\\s*SELECT\\s+current_setting\\(([^()]*)\\)(\\s+AS\\s+[a-z_][a-z0-9_]*)?\\s*\\)(\\s+AS\\s+[a-z_][a-z0-9_]*)?\\s*\\)';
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
    using_expression := policy_row.qual;
    check_expression := policy_row.with_check;

    if using_expression is not null then
      while using_expression ~* nested_uid_pattern loop
        using_expression := regexp_replace(using_expression, nested_uid_pattern, '(SELECT auth.uid())', 'gi');
      end loop;
      while using_expression ~* nested_setting_pattern loop
        using_expression := regexp_replace(using_expression, nested_setting_pattern, '(SELECT current_setting(\\1))', 'gi');
      end loop;
    end if;

    if check_expression is not null then
      while check_expression ~* nested_uid_pattern loop
        check_expression := regexp_replace(check_expression, nested_uid_pattern, '(SELECT auth.uid())', 'gi');
      end loop;
      while check_expression ~* nested_setting_pattern loop
        check_expression := regexp_replace(check_expression, nested_setting_pattern, '(SELECT current_setting(\\1))', 'gi');
      end loop;
    end if;

    alter_statement := format('ALTER POLICY %I ON %I.%I', policy_row.policyname, policy_row.schemaname, policy_row.tablename);
    if using_expression is not null then alter_statement := alter_statement || format(' USING (%s)', using_expression); end if;
    if check_expression is not null then alter_statement := alter_statement || format(' WITH CHECK (%s)', check_expression); end if;
    execute alter_statement;
  end loop;
end;
$migration$;
