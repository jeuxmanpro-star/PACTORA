\set ON_ERROR_STOP on

-- Tables intentionally kept without row policies must not be reachable by client roles.
-- RLS enabled with zero policies is fail-closed only while no client table grant exists.
DO $test$
DECLARE
  exposed_table text;
BEGIN
  SELECT format('%I.%I', n.nspname, c.relname)
    INTO exposed_table
  FROM pg_catalog.pg_class c
  JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
  WHERE n.nspname = 'public'
    AND c.relkind IN ('r', 'p')
    AND c.relrowsecurity
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.pg_policies p
      WHERE p.schemaname = n.nspname
        AND p.tablename = c.relname
    )
    AND (
      has_table_privilege('anon', c.oid, 'SELECT')
      OR has_table_privilege('anon', c.oid, 'INSERT')
      OR has_table_privilege('anon', c.oid, 'UPDATE')
      OR has_table_privilege('anon', c.oid, 'DELETE')
      -- These table-level privileges bypass row policies or enable unsafe references/triggers.
      OR has_table_privilege('anon', c.oid, 'TRUNCATE')
      OR has_table_privilege('anon', c.oid, 'REFERENCES')
      OR has_table_privilege('anon', c.oid, 'TRIGGER')
      OR has_table_privilege('authenticated', c.oid, 'SELECT')
      OR has_table_privilege('authenticated', c.oid, 'INSERT')
      OR has_table_privilege('authenticated', c.oid, 'UPDATE')
      OR has_table_privilege('authenticated', c.oid, 'DELETE')
      OR has_table_privilege('authenticated', c.oid, 'TRUNCATE')
      OR has_table_privilege('authenticated', c.oid, 'REFERENCES')
      OR has_table_privilege('authenticated', c.oid, 'TRIGGER')
    )
  ORDER BY n.nspname, c.relname
  LIMIT 1;

  IF exposed_table IS NOT NULL THEN
    RAISE EXCEPTION 'RLS-enabled table without policies is still granted to a client role: %', exposed_table;
  END IF;
END;
$test$;
