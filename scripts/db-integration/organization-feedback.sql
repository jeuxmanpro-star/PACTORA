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
    OR NOT has_column_privilege('authenticated', feedback_oid, 'organization_id', 'INSERT')
    OR NOT has_column_privilege('authenticated', feedback_oid, 'message', 'INSERT')
    OR has_column_privilege('authenticated', feedback_oid, 'status', 'INSERT')
    OR has_column_privilege('authenticated', feedback_oid, 'created_at', 'INSERT') THEN
    RAISE EXCEPTION 'authenticated must be able to submit allowed feedback fields and read own feedback';
  END IF;
  SELECT count(*) INTO policy_count FROM pg_catalog.pg_policies
  WHERE schemaname = 'public' AND tablename = 'organization_feedback' AND cmd IN ('SELECT', 'INSERT');
  IF policy_count <> 2 THEN
    RAISE EXCEPTION 'organization_feedback must expose exactly its own-row SELECT and active-member INSERT policies';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_catalog.pg_trigger WHERE tgrelid = feedback_oid AND tgname = 'organization_feedback_rate_limit' AND NOT tgisinternal) THEN
    RAISE EXCEPTION 'organization_feedback must enforce the submission rate limit';
  END IF;
  IF has_function_privilege('anon', 'public.enforce_organization_feedback_rate_limit()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.enforce_organization_feedback_rate_limit()', 'EXECUTE')
    OR (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = 'public.enforce_organization_feedback_rate_limit()'::regprocedure) THEN
    RAISE EXCEPTION 'feedback rate-limit trigger function must not be directly executable by client roles';
  END IF;
END;
$test$;
