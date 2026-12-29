\set ON_ERROR_STOP on
DO $test$
DECLARE
  feedback_oid oid := 'public.organization_feedback'::regclass;
  policy_count integer;
BEGIN
  IF NOT (SELECT relrowsecurity FROM pg_catalog.pg_class WHERE oid = feedback_oid) THEN
    RAISE EXCEPTION 'organization_feedback must have RLS enabled';
  END IF;
  IF has_table_privilege('anon', feedback_oid, 'SELECT')
    OR has_table_privilege('anon', feedback_oid, 'INSERT')
    OR has_table_privilege('authenticated', feedback_oid, 'UPDATE')
    OR has_table_privilege('authenticated', feedback_oid, 'DELETE') THEN
    RAISE EXCEPTION 'organization_feedback grants exceed the client access contract';
  END IF;
  IF NOT has_table_privilege('authenticated', feedback_oid, 'SELECT')
    OR NOT has_table_privilege('authenticated', feedback_oid, 'INSERT') THEN
    RAISE EXCEPTION 'authenticated must be able to submit and read own organization feedback';
  END IF;
  SELECT count(*) INTO policy_count FROM pg_catalog.pg_policies
  WHERE schemaname = 'public' AND tablename = 'organization_feedback' AND cmd IN ('SELECT', 'INSERT');
  IF policy_count <> 2 THEN
    RAISE EXCEPTION 'organization_feedback must expose exactly its own-row SELECT and active-member INSERT policies';
  END IF;
END;
$test$;
