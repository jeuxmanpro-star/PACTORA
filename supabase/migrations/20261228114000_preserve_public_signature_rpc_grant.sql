-- Public signing is an intentional token-scoped endpoint. The function validates
-- the bearer token, requires a successful preview, and records explicit consent.
-- Keep the client grant explicit after the internal-RPC hardening migrations.
revoke all on function public.record_public_signature(text,text,text) from public;
grant execute on function public.record_public_signature(text,text,text) to anon, authenticated;
