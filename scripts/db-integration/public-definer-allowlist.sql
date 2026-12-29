\set ON_ERROR_STOP on

-- Anonymous SECURITY DEFINER RPCs are an explicit, reviewed public API surface, including hash-authenticated developer API v1 endpoints.
-- Keep this allowlist synchronized with the bearer-token/public-form/signature flows.
DO $test$
DECLARE
  allowed_signatures text[] := ARRAY[
    'api_v1_begin_idempotent_request(text,text,text,text,text)',
    'api_v1_get_organization_form(text,uuid)',
    'api_v1_get_sales_document(text,uuid)',
    'api_v1_list_business_contacts(text,integer,integer)',
    'api_v1_list_events(text,integer,integer)',
    'api_v1_list_form_submissions(text,uuid,integer,integer)',
    'api_v1_list_organization_forms(text,integer,integer)',
    'api_v1_list_sales_documents(text,integer,integer)',
    'api_v1_create_business_contact(text,text,text,text,text,text,text)',
    'api_v1_create_business_contact_idempotent(text,text,text,text,text,text,text,text,text)',
    'authenticate_organization_api_key(text)',
    'can_upload_supplier_rfq_object(text)',
    'create_supplier_rfq_attachment_ticket(text,text,text,bigint)',
    'delegate_public_signature(text,text,text,text,text,text)',
    'finalize_supplier_rfq_attachment(text,text)',
    'get_public_organization_form(text)',
    'get_public_organization_form_results(text)',
    'list_supplier_rfq_attachments_by_invitation(text)',
    'list_supplier_rfq_messages_by_invitation(text)',
    'resolve_payment_receipt_share(text)',
    'resolve_payment_receipt_share_pdf(text)',
    'resolve_supplier_rfq_invitation(text)',
    'record_public_signature_location(text,text,numeric,numeric,numeric,timestamp with time zone)',
    'send_supplier_rfq_message_by_invitation(text,text)',
    'submit_supplier_rfq_quote_by_invitation(text,text,integer,date,text,jsonb)',
    'submit_supplier_rfq_quote_revision_by_invitation(text,text,integer,date,text,jsonb)'
  ];
  actual_signature text;
  v_count integer;
  optional_signatures text[] := ARRAY['get_public_signature_request(text)'];
  authenticated_only_signatures text[] := ARRAY[
    'cash_account_available_balance(uuid,date)',
    'match_cash_reconciliation_line(uuid,uuid,text,uuid)',
    'publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint)',
    'create_organization_webhook_endpoint(uuid,text,text,text,text,text[])',
    'disable_organization_webhook_endpoint(uuid,uuid)',
    'list_organization_webhook_deliveries(uuid,uuid,integer)',
    'list_organization_webhook_endpoints(uuid)',
    'advance_marketplace_pact_install_atomic(uuid,text,text,text,text,bigint,uuid,text,text)',
    'approve_expense(uuid,uuid)',
    'create_commercial_voucher(uuid,text,text,character varying,text,bigint,integer,bigint,date,date,integer,text,text,text)',
    'create_expense_with_lines(uuid,uuid,text,text,date,date,character varying,text,jsonb)',
    'publish_marketplace_pact_package(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint)',
    'register_docx_document_version_atomic(uuid,uuid,uuid,uuid,text,text,bigint,text)',
    'register_marketplace_pact_install(uuid,uuid,uuid,uuid,text,text,bigint,text,text)',
    'register_pact_document_version_atomic(uuid,uuid,uuid,text,text,bigint,text,integer,text,text)',
    'register_pispi_invoice_payment_request(uuid,text,text,bigint,text,text)',
    'update_pispi_invoice_payment_request(uuid,text,text,text)',
    'get_organization_ai_settings(uuid,text)',
    'set_organization_ai_consent(uuid,boolean,text)'
  ];
  service_only_signatures text[] := ARRAY[
    'api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb)',
    'claim_due_webhook_deliveries(integer)',    'consume_supplier_rfq_portal_read_limit(text)',
    'consume_organization_api_rate_limit(text,integer,integer)',
    'consume_public_form_submission_limit(text,text,integer,integer)',
    'enqueue_organization_webhook_event(uuid,text,jsonb,uuid)',
    'submit_public_organization_form(text,jsonb)',
    'record_public_signature(text,text,text)',
    'record_public_signature_with_image(text,text,text,text,text,text,numeric,numeric,numeric,timestamp with time zone)',
    'record_public_signature_with_optional_location(text,text,text,text,numeric,numeric,numeric,timestamp with time zone)',
    'consume_organization_ai_request_quota(uuid,uuid)'
  ];
  unexpected_signature text;
  bad_search_path text;
BEGIN
  -- No newly-created privileged RPC may silently become an anonymous endpoint.
  SELECT p.oid::regprocedure::text
  INTO unexpected_signature
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
    AND p.oid::regprocedure::text <> ALL (allowed_signatures)
    AND p.oid::regprocedure::text <> ALL (optional_signatures)
  LIMIT 1;

  IF unexpected_signature IS NOT NULL THEN
    RAISE EXCEPTION 'Unreviewed anonymous SECURITY DEFINER endpoint: %', unexpected_signature;
  END IF;

  -- Every intentional public endpoint must remain present and callable.
  FOREACH actual_signature IN ARRAY allowed_signatures LOOP
    IF to_regprocedure('public.' || actual_signature) IS NULL THEN
      RAISE EXCEPTION 'Expected public SECURITY DEFINER endpoint is missing: %', actual_signature;
    END IF;

    IF NOT has_function_privilege('anon', to_regprocedure('public.' || actual_signature), 'EXECUTE') THEN
      RAISE EXCEPTION 'Expected anonymous endpoint lost EXECUTE: %', actual_signature;
    END IF;
  END LOOP;

  -- Webhook administration is authenticated-only; internal queues and quota mutations are service-only.
  FOREACH actual_signature IN ARRAY authenticated_only_signatures LOOP
    IF to_regprocedure('public.' || actual_signature) IS NULL THEN
      RAISE EXCEPTION 'Expected authenticated webhook RPC is missing: %', actual_signature;
    END IF;
    IF has_function_privilege('anon', to_regprocedure('public.' || actual_signature), 'EXECUTE') THEN
      RAISE EXCEPTION 'Webhook administration RPC is executable by anon: %', actual_signature;
    END IF;
    IF NOT has_function_privilege('authenticated', to_regprocedure('public.' || actual_signature), 'EXECUTE') THEN
      RAISE EXCEPTION 'Webhook administration RPC lost authenticated EXECUTE: %', actual_signature;
    END IF;
  END LOOP;

  FOREACH actual_signature IN ARRAY service_only_signatures LOOP
    IF to_regprocedure('public.' || actual_signature) IS NULL THEN
      RAISE EXCEPTION 'Expected service-only webhook RPC is missing: %', actual_signature;
    END IF;
    IF has_function_privilege('anon', to_regprocedure('public.' || actual_signature), 'EXECUTE')
      OR has_function_privilege('authenticated', to_regprocedure('public.' || actual_signature), 'EXECUTE') THEN
      RAISE EXCEPTION 'Internal webhook RPC is executable by a client role: %', actual_signature;
    END IF;
    IF NOT has_function_privilege('service_role', to_regprocedure('public.' || actual_signature), 'EXECUTE') THEN
      RAISE EXCEPTION 'Internal webhook RPC lost service_role EXECUTE: %', actual_signature;
    END IF;
  END LOOP;

  -- Anonymous RPCs must be granted directly to anon, never inherited from PUBLIC.
  -- This prevents newly-added broad default grants from silently widening the API.
  SELECT p.oid::regprocedure::text
  INTO unexpected_signature
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
    AND EXISTS (
      SELECT 1
      FROM pg_catalog.aclexplode(
        coalesce(p.proacl, pg_catalog.acldefault('f', p.proowner))
      ) AS acl
      WHERE acl.grantee = 0
        AND acl.privilege_type = 'EXECUTE'
    )
  LIMIT 1;

  IF unexpected_signature IS NOT NULL THEN
    RAISE EXCEPTION 'Anonymous SECURITY DEFINER endpoint inherits EXECUTE from PUBLIC: %', unexpected_signature;
  END IF;

  -- SECURITY DEFINER functions exposed to anon must never inherit a mutable search path.
  SELECT p.oid::regprocedure::text
  INTO bad_search_path
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public'
    AND p.prosecdef
    AND has_function_privilege('anon', p.oid, 'EXECUTE')
    AND NOT EXISTS (
      SELECT 1
      FROM pg_catalog.unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS setting
      WHERE setting IN ('search_path=', 'search_path=""', 'search_path=pg_catalog, public')
    )
  LIMIT 1;

  IF bad_search_path IS NOT NULL THEN
    RAISE EXCEPTION 'Anonymous SECURITY DEFINER endpoint has an unsafe/unpinned search_path: %', bad_search_path;
  END IF;

  -- Every client-callable SECURITY DEFINER RPC must pin a trusted search_path.
  -- Empty search_path and pg_catalog-first public are both accepted.
  SELECT p.oid::regprocedure::text INTO bad_search_path
  FROM pg_catalog.pg_proc p JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND (has_function_privilege('anon', p.oid, 'EXECUTE') OR has_function_privilege('authenticated', p.oid, 'EXECUTE'))
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS setting
      WHERE setting IN ('search_path=', 'search_path=""', 'search_path=pg_catalog, public')
    ) LIMIT 1;
  IF bad_search_path IS NOT NULL THEN
    RAISE EXCEPTION 'Client-callable SECURITY DEFINER RPC has no approved pinned search_path: %', bad_search_path;
  END IF;

  -- New functions created by the migration owner must not inherit client EXECUTE grants.
  -- Existing RPCs keep their explicit grants; future endpoints must opt in deliberately.
  SELECT count(*) INTO v_count
  FROM pg_catalog.pg_default_acl d
  JOIN pg_catalog.pg_namespace ns ON ns.oid = d.defaclnamespace
  CROSS JOIN LATERAL pg_catalog.aclexplode(d.defaclacl) acl
  WHERE d.defaclrole = 'postgres'::regrole
    AND ns.nspname = 'public'
    AND d.defaclobjtype = 'f'
    AND acl.privilege_type = 'EXECUTE'
    AND acl.grantee IN (0, 'anon'::regrole, 'authenticated'::regrole);
  IF v_count <> 0 THEN
    RAISE EXCEPTION 'Future public functions inherit EXECUTE for PUBLIC/anon/authenticated';
  END IF;


  -- Every SECURITY DEFINER function must use a trusted, pinned search_path.
  SELECT p.oid::regprocedure::text INTO bad_search_path
  FROM pg_catalog.pg_proc p
  JOIN pg_catalog.pg_namespace n ON n.oid = p.pronamespace
  WHERE n.nspname = 'public' AND p.prosecdef
    AND NOT EXISTS (
      SELECT 1 FROM pg_catalog.unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS setting
      WHERE setting IN ('search_path=', 'search_path=""', 'search_path=pg_catalog, public')
    )
  LIMIT 1;
  IF bad_search_path IS NOT NULL THEN
    RAISE EXCEPTION 'SECURITY DEFINER function has an unsafe search_path: %', bad_search_path;
  END IF;

  -- The voucher-safe view must preserve caller RLS rather than execute as its owner.
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname = 'public'
      AND c.relname = 'commercial_vouchers_safe'
      AND c.reloptions @> ARRAY['security_invoker=true', 'security_barrier=true']
  ) THEN
    RAISE EXCEPTION 'Commercial voucher safe view must be security-invoker and security-barrier';
  END IF;

  -- Neither anonymous nor authenticated clients may create objects in public.
  IF has_schema_privilege('anon', 'public', 'CREATE')
    OR has_schema_privilege('authenticated', 'public', 'CREATE') THEN
    RAISE EXCEPTION 'Client roles can CREATE objects in public schema';
  END IF;

  -- Privileged platform-wide policy mutation must not resolve objects through a mutable schema.
  IF NOT EXISTS (
    SELECT 1
    FROM pg_catalog.pg_proc p
    WHERE p.oid = to_regprocedure('public.set_marketplace_commerce_policy(integer)')
      AND p.prosecdef
      AND EXISTS (
        SELECT 1
        FROM pg_catalog.unnest(coalesce(p.proconfig, ARRAY[]::text[])) AS setting
        -- PostgreSQL stores an empty GUC value in proconfig as search_path="".
        WHERE split_part(setting, '=', 1) = 'search_path'
          AND btrim(split_part(setting, '=', 2), '"') = ''
      )
  ) THEN
    RAISE EXCEPTION 'Marketplace commerce policy RPC must be SECURITY DEFINER with an empty search_path';
  END IF;
END;
$test$;

-- Verify effective defaults by creating a real function after the revocation.
-- This catches the global PUBLIC EXECUTE default, which is not represented by
-- the schema-specific pg_default_acl row alone.
CREATE FUNCTION public.__pactora_default_acl_probe()
RETURNS integer
LANGUAGE sql
AS $$ SELECT 1 $$;

DO $default_acl_test$
BEGIN
  IF has_function_privilege('anon', 'public.__pactora_default_acl_probe()'::regprocedure, 'EXECUTE')
    OR has_function_privilege('authenticated', 'public.__pactora_default_acl_probe()'::regprocedure, 'EXECUTE') THEN
    RAISE EXCEPTION 'New public functions remain executable by anon or authenticated';
  END IF;
END;
$default_acl_test$;

DROP FUNCTION public.__pactora_default_acl_probe();
