-- The generic idempotency completion RPC is an internal server callback.
-- API clients may claim an operation, but must not forge a cached HTTP response.
revoke all on function public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb)
  from public, anon, authenticated;
grant execute on function public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb)
  to service_role;
