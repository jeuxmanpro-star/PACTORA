-- The rate-limit window and threshold are server policy, never caller-controlled RPC inputs.
-- The Next.js API enforces this through its server-only Supabase admin client.
revoke all on function public.consume_organization_api_rate_limit(text,integer,integer)
  from public, anon, authenticated;
grant execute on function public.consume_organization_api_rate_limit(text,integer,integer)
  to service_role;
