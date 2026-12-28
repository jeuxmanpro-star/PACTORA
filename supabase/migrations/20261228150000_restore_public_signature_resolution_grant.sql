-- Public signing-link lookup is intentionally exposed only through an unguessable bearer token.
-- The function hashes the supplied token, rejects malformed/expired links and returns no
-- metadata for expired envelopes. Keep the RPC available to the anonymous signing page.
revoke all on function public.get_public_signature_request(text)
  from public, anon, authenticated;
grant execute on function public.get_public_signature_request(text)
  to anon, authenticated;
