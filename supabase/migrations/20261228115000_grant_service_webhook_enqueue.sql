-- The event outbox writer is internal: client roles stay denied, the trusted
-- server role can enqueue events for authenticated API workflows.
revoke all on function public.enqueue_organization_webhook_event(uuid,text,jsonb,uuid)
  from public, anon, authenticated;
grant execute on function public.enqueue_organization_webhook_event(uuid,text,jsonb,uuid)
  to service_role;
