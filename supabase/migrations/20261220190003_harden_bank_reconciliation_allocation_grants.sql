-- Restrict the allocation register Data API surface to authenticated managers.
-- RLS remains enabled; only authenticated users receive SELECT and the policy checks manager membership.
revoke all on table public.cash_reconciliation_line_allocations from public,anon,authenticated;
grant select on table public.cash_reconciliation_line_allocations to authenticated;
