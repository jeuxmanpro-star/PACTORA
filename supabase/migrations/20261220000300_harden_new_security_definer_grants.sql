-- Harden client execution grants for newly integrated platform billing and procurement functions.
-- Public receipt resolvers remain callable by anon because their bearer-token hash is
-- validated server-side by the resolver and they intentionally serve public share links.

-- Authenticated business RPCs: no anonymous execution; authenticated grants remain intact.
revoke all on function public.approve_purchase_order(uuid, uuid) from public, anon;
revoke all on function public.create_purchase_order(uuid, uuid, text, character varying, date, date, text, jsonb) from public, anon;
revoke all on function public.issue_purchase_order(uuid, uuid) from public, anon;
revoke all on function public.link_purchase_order_expense(uuid, uuid, uuid) from public, anon;
revoke all on function public.record_goods_receipt(uuid, uuid, date, text, jsonb) from public, anon;
revoke all on function public.reject_purchase_order(uuid, uuid, text) from public, anon;
revoke all on function public.submit_purchase_order(uuid, uuid) from public, anon;

-- Trigger-only SECURITY DEFINER functions are not client APIs.
revoke all on function public.grant_platform_subscription_entitlements() from public, anon, authenticated;
revoke all on function public.guard_goods_receipt_immutable() from public, anon, authenticated;
revoke all on function public.guard_platform_plan_entitlement_value() from public, anon, authenticated;
revoke all on function public.guard_purchase_order_update() from public, anon, authenticated;
