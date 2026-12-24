-- Trigger functions are implementation details, not callable Data API endpoints.
revoke all on function public.guard_organization_task_lifecycle() from public, anon, authenticated;
revoke all on function public.record_organization_task_event() from public, anon, authenticated;
revoke all on function public.audit_organization_task_event() from public, anon, authenticated;
