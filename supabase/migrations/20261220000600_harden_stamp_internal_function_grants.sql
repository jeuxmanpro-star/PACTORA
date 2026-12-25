-- Stamp evidence and storage helper grants.
-- Trigger functions are internal and must not be callable through PostgREST RPC.
revoke all on function public.audit_stamp_asset_change() from public, anon, authenticated;
revoke all on function public.guard_document_stamp_application_immutable() from public, anon, authenticated;

-- Storage RLS uses this helper for manager-only orphan cleanup. Keep authenticated
-- execution for policy evaluation, but never expose it to anonymous callers.
revoke all on function public.can_delete_unregistered_stamp_object(text) from public, anon;
grant execute on function public.can_delete_unregistered_stamp_object(text) to authenticated;
