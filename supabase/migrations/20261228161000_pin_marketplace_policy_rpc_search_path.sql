-- Pin the platform-wide marketplace policy RPC to an empty search path.
-- All non-catalog objects referenced by the function are schema-qualified.
ALTER FUNCTION public.set_marketplace_commerce_policy(integer)
  SET search_path = '';
