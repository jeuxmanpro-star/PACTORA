-- Harden SECURITY DEFINER function execution in the exposed public schema.
-- Authenticated business RPCs retain their existing authenticated grants.
-- The two receipt-share resolvers remain callable by anon because they are
-- intentionally used by the public, bearer-token-protected receipt flow.

DO $grant_hardening$
DECLARE
  v_function regprocedure;
BEGIN
  FOR v_function IN
    SELECT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.prosecdef
  LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %s FROM PUBLIC, anon',
      v_function
    );
  END LOOP;

  -- Trigger entry points are not RPC endpoints. PostgreSQL checks the
  -- trigger function privilege when the trigger is created, not per row.
  FOR v_function IN
    SELECT DISTINCT p.oid::regprocedure
    FROM pg_proc p
    JOIN pg_namespace n ON n.oid = p.pronamespace
    JOIN pg_trigger t ON t.tgfoid = p.oid
    WHERE n.nspname = 'public'
      AND p.prosecdef
      AND NOT t.tgisinternal
  LOOP
    EXECUTE format(
      'REVOKE EXECUTE ON FUNCTION %s FROM authenticated',
      v_function
    );
  END LOOP;
END;
$grant_hardening$;

-- Internal SECURITY DEFINER helpers; not client-facing RPC endpoints.
REVOKE EXECUTE ON FUNCTION public.refresh_expense_totals(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.refresh_sales_document_totals(uuid)
  FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.sync_invoice_financial_status(uuid)
  FROM PUBLIC, anon, authenticated;

-- Bearer-token receipt resolvers intentionally remain public.
GRANT EXECUTE ON FUNCTION public.resolve_payment_receipt_share(text) TO anon;
GRANT EXECUTE ON FUNCTION public.resolve_payment_receipt_share_pdf(text) TO anon;

-- Fail closed if anonymous SECURITY DEFINER execution remains outside the
-- two deliberately public receipt resolvers.
DO $grant_validation$
DECLARE
  v_count integer;
BEGIN
  SELECT count(*)
  INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
    AND p.proname NOT IN (
      'resolve_payment_receipt_share',
      'resolve_payment_receipt_share_pdf'
    );

  IF v_count <> 0 THEN
    RAISE EXCEPTION
      'Security hardening incomplete: % SECURITY DEFINER functions remain executable by anon',
      v_count;
  END IF;

  SELECT count(*)
  INTO v_count
  FROM pg_proc p
  JOIN pg_namespace n ON n.oid = p.pronamespace
  JOIN pg_trigger t ON t.tgfoid = p.oid
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND NOT t.tgisinternal
    AND has_function_privilege('authenticated', p.oid, 'EXECUTE');

  IF v_count <> 0 THEN
    RAISE EXCEPTION
      'Security hardening incomplete: % trigger functions remain executable by authenticated',
      v_count;
  END IF;

  IF has_function_privilege(
    'authenticated',
    'public.refresh_expense_totals(uuid)'::regprocedure,
    'EXECUTE'
  ) OR has_function_privilege(
    'authenticated',
    'public.refresh_sales_document_totals(uuid)'::regprocedure,
    'EXECUTE'
  ) OR has_function_privilege(
    'authenticated',
    'public.sync_invoice_financial_status(uuid)'::regprocedure,
    'EXECUTE'
  ) THEN
    RAISE EXCEPTION 'Internal financial helper functions remain client-executable';
  END IF;
END;
$grant_validation$;
