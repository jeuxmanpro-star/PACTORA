-- Public form writes and caller-controlled rate-limit fingerprints must never be direct Data API RPCs.
-- The public HTTP route validates the form, computes the fingerprint server-side, then uses service_role.
revoke all on function public.consume_public_form_submission_limit(text,text,integer,integer)
  from public, anon, authenticated;
grant execute on function public.consume_public_form_submission_limit(text,text,integer,integer)
  to service_role;

revoke all on function public.submit_public_organization_form(text,jsonb)
  from public, anon, authenticated;
grant execute on function public.submit_public_organization_form(text,jsonb)
  to service_role;
