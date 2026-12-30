-- Cash views must evaluate underlying table privileges and RLS as the requesting user.
-- Keep the security barrier while preventing view-owner privilege escalation.
alter view public.cash_account_balances set (security_invoker = true);
alter view public.cash_account_movements set (security_invoker = true);
