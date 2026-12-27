-- The preceding optimization migration can wrap an already scalar auth.uid()
-- subquery a second time when pg_policies deparses it with an alias. Collapse
-- repeated scalar wrappers so the planner still evaluates request identity once
-- per statement and the RLS expression remains readable.
do $$
declare
  policy_row record;
  using_expression text;
  check_expression text;
  alter_statement text;
  nested_uid_pattern constant text :=
    '\\(\\s*SELECT\\s+\\(\\s*SELECT\\s+auth\\.uid\\(\\)(\\s+AS\\s+uid)?\\s*\\)(\\s+AS\\s+uid)?\\s*\\)';
begin
  for policy_row in
    select schemaname, tablename, policyname, qual, with_check
    from pg_catalog.pg_policies
    where schemaname = 'public'
      and (
        coalesce(qual, '') ~* 'auth\\.uid\\s*\\('
        or coalesce(with_check, '') ~* 'auth\\.uid\\s*\\('
      )
  loop
    using_expression := policy_row.qual;
    check_expression := policy_row.with_check;

    if using_expression is not null then
      while using_expression ~* nested_uid_pattern loop
        using_expression := regexp_replace(
          using_expression,
          nested_uid_pattern,
          '( SELECT auth.uid() AS uid)',
          'gi'
        );
      end loop;
    end if;

    if check_expression is not null then
      while check_expression ~* nested_uid_pattern loop
        check_expression := regexp_replace(
          check_expression,
          nested_uid_pattern,
          '( SELECT auth.uid() AS uid)',
          'gi'
        );
      end loop;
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
