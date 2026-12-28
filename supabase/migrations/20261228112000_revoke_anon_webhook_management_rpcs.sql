-- These RPCs require an authenticated organization owner/admin. Supabase default
-- function grants can give anon EXECUTE even when PUBLIC was revoked explicitly.
revoke all on function public.create_organization_webhook_endpoint(uuid,text,text,text,text,text[]) from public, anon;
revoke all on function public.list_organization_webhook_endpoints(uuid) from public, anon;
revoke all on function public.disable_organization_webhook_endpoint(uuid,uuid) from public, anon;
revoke all on function public.list_organization_webhook_deliveries(uuid,uuid,integer) from public, anon;
grant execute on function public.create_organization_webhook_endpoint(uuid,text,text,text,text,text[]) to authenticated;
grant execute on function public.list_organization_webhook_endpoints(uuid) to authenticated;
grant execute on function public.disable_organization_webhook_endpoint(uuid,uuid) to authenticated;
grant execute on function public.list_organization_webhook_deliveries(uuid,uuid,integer) to authenticated;
