-- Tighten the four service-only marketplace payment RPCs: pg_catalog must
-- precede public so built-ins cannot be shadowed by objects in an exposed schema.
ALTER FUNCTION public.attach_marketplace_cinetpay_checkout(uuid,text,text,text,text,text)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.confirm_marketplace_pact_payment(uuid,text,text,text,text)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.fail_marketplace_pact_payment(uuid,text,text,text)
  SET search_path = pg_catalog, public;
ALTER FUNCTION public.mark_marketplace_pact_payment_failed(uuid,text,text,text)
  SET search_path = pg_catalog, public;

-- Prevent future migrations from accidentally exposing new SECURITY DEFINER RPCs.
-- Existing functions and their explicit grants are unchanged by this default-only rule.
ALTER DEFAULT PRIVILEGES IN SCHEMA public
  REVOKE EXECUTE ON FUNCTIONS FROM PUBLIC, anon, authenticated;
