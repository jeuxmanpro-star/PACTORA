-- The voucher safe view intentionally omits the one-way code digest.
-- Execute it with caller privileges so underlying table RLS remains authoritative.
alter view public.commercial_vouchers_safe
  set (security_invoker = true, security_barrier = true);
