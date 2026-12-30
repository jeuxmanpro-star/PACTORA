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
    OR has_table_privilege('anon', feedback_oid, 'UPDATE')
    OR has_table_privilege('anon', feedback_oid, 'DELETE')
    OR has_table_privilege('authenticated', feedback_oid, 'DELETE') THEN
    RAISE EXCEPTION 'organization_feedback grants exceed the client access contract';
  END IF;
  IF NOT has_table_privilege('authenticated', feedback_oid, 'SELECT')
    OR NOT has_column_privilege('authenticated', feedback_oid, 'organization_id', 'INSERT')
    OR NOT has_column_privilege('authenticated', feedback_oid, 'message', 'INSERT')
    OR has_column_privilege('authenticated', feedback_oid, 'status', 'INSERT')
    OR has_column_privilege('authenticated', feedback_oid, 'created_at', 'INSERT')
    OR NOT has_column_privilege('authenticated', feedback_oid, 'status', 'UPDATE')
    OR has_column_privilege('authenticated', feedback_oid, 'message', 'UPDATE')
    OR has_column_privilege('authenticated', feedback_oid, 'rating', 'UPDATE')
    OR has_column_privilege('authenticated', feedback_oid, 'user_id', 'UPDATE') THEN
    RAISE EXCEPTION 'authenticated feedback access must be limited to submissions and status-only triage';
  END IF;
  SELECT count(*) INTO policy_count FROM pg_catalog.pg_policies
  WHERE schemaname = 'public' AND tablename = 'organization_feedback' AND cmd = 'SELECT';
  IF policy_count <> 2 THEN
    RAISE EXCEPTION 'feedback SELECT must include own-row and active-admin policies only';
  END IF;
  SELECT count(*) INTO policy_count FROM pg_catalog.pg_policies
  WHERE schemaname = 'public' AND tablename = 'organization_feedback' AND cmd = 'INSERT';
  IF policy_count <> 1 THEN
    RAISE EXCEPTION 'feedback INSERT must be limited to active members submitting their own entries';
  END IF;
  SELECT count(*) INTO policy_count FROM pg_catalog.pg_policies
  WHERE schemaname = 'public' AND tablename = 'organization_feedback' AND cmd = 'UPDATE';
  IF policy_count <> 1 THEN
    RAISE EXCEPTION 'feedback UPDATE must have exactly one owner/admin status policy';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'organization_feedback'
      AND policyname = 'organization_feedback_admin_select'
      AND qual LIKE '%is_org_admin%'
  ) OR NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_policies
    WHERE schemaname = 'public' AND tablename = 'organization_feedback'
      AND policyname = 'organization_feedback_admin_update_status'
      AND qual LIKE '%is_org_admin%' AND with_check LIKE '%is_org_admin%'
  ) THEN
    RAISE EXCEPTION 'feedback admin policies must be independently tenant-scoped';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = feedback_oid AND tgname = 'organization_feedback_rate_limit' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'organization_feedback must enforce the submission rate limit';
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_catalog.pg_trigger
    WHERE tgrelid = feedback_oid AND tgname = 'organization_feedback_status_audit' AND NOT tgisinternal
  ) THEN
    RAISE EXCEPTION 'feedback status changes must be recorded in the audit log';
  END IF;
  IF has_function_privilege('anon', 'public.enforce_organization_feedback_rate_limit()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.enforce_organization_feedback_rate_limit()', 'EXECUTE')
    OR (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = 'public.enforce_organization_feedback_rate_limit()'::regprocedure) THEN
    RAISE EXCEPTION 'feedback rate-limit trigger function must not be directly executable by client roles';
  END IF;
  IF has_function_privilege('anon', 'public.audit_organization_feedback_status_change()', 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.audit_organization_feedback_status_change()', 'EXECUTE')
    OR NOT (SELECT prosecdef FROM pg_catalog.pg_proc WHERE oid = 'public.audit_organization_feedback_status_change()'::regprocedure) THEN
    RAISE EXCEPTION 'feedback audit trigger must be SECURITY DEFINER and not directly executable by clients';
  END IF;
END;
$test$;
