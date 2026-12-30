-- Preserve the platform-policy RPC's intentionally empty search_path.
-- Its implementation schema-qualifies all non-catalog objects.
alter function public.set_marketplace_commerce_policy(integer)
  set search_path = '';
