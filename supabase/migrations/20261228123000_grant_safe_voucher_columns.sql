-- SECURITY INVOKER makes the safe view honor the querying member's RLS.
-- Grant only the columns projected by that view; the sensitive code digest stays
-- inaccessible to client roles. Organization membership remains enforced by RLS.
grant select (
  id, organization_id, voucher_number, kind, code_hint, currency, value_mode,
  value_minor, percent_basis_points, balance_minor, minimum_purchase_minor,
  valid_from, valid_until, max_redemptions, redemption_count, status,
  recipient_name, recipient_email, terms, created_by, created_at, updated_at,
  activated_at
) on public.commercial_vouchers to authenticated;
