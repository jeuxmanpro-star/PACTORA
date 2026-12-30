-- Internal maintenance and trigger functions must not be callable through PostgREST RPC.
-- The chat-channel function is invoked by its existing database trigger only.
revoke all on function public.create_default_organization_chat_channel()
  from public, anon, authenticated;

-- Expired API idempotency rows are purged only by the authenticated server-side cron worker.
revoke all on function public.purge_expired_api_idempotency()
  from public, anon, authenticated;
grant execute on function public.purge_expired_api_idempotency()
  to service_role;
