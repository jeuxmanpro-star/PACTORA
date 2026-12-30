-- PACTORA SIGN: keep public signing reads public, but route signing mutations through the trusted server.
-- The Next.js server action validates and stores the PNG before invoking this RPC with service_role.
-- Direct anon/authenticated RPC calls could otherwise bypass the server-side evidence pipeline.

revoke all on function public.record_public_signature_with_image(
  text,text,text,text,text,text,numeric,numeric,numeric,timestamptz
) from public, anon, authenticated;
grant execute on function public.record_public_signature_with_image(
  text,text,text,text,text,text,numeric,numeric,numeric,timestamptz
) to service_role;

-- These helpers are only invoked from the SECURITY DEFINER wrapper above.
revoke all on function public.record_public_signature_with_optional_location(
  text,text,text,text,numeric,numeric,numeric,timestamptz
) from public, anon, authenticated;

revoke all on function public.record_public_signature_location(
  text,text,numeric,numeric,numeric,timestamptz
) from public, anon, authenticated;

revoke all on function public.record_public_signature(
  text,text,text
) from public, anon, authenticated;

grant execute on function public.record_public_signature_with_optional_location(
  text,text,text,text,numeric,numeric,numeric,timestamptz
) to service_role;

grant execute on function public.record_public_signature_location(
  text,text,numeric,numeric,numeric,timestamptz
) to service_role;

grant execute on function public.record_public_signature(
  text,text,text
) to service_role;
