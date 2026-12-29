-- LOCUS is a separate, consented evidence capture flow and remains a public token-bearing RPC.
-- Restore explicit client grants after the SIGN image-mutation boundary was narrowed.
-- PUBLIC remains revoked: only the intended API roles can execute this function.

revoke all on function public.record_public_signature_location(
  text,text,numeric,numeric,numeric,timestamptz
) from public, anon, authenticated;

grant execute on function public.record_public_signature_location(
  text,text,numeric,numeric,numeric,timestamptz
) to anon, authenticated, service_role;
