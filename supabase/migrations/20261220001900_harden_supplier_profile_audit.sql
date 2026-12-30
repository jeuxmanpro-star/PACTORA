-- Trigger-only function; never expose it as a callable Data API RPC.
revoke all on function public.audit_supplier_profile_change() from public, anon, authenticated;
