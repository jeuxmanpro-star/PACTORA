-- Keep internal accounting source processing private after later pipeline extensions.
-- The trigger and manager-only batch RPC run this SECURITY DEFINER function as its owner.
-- A later CREATE OR REPLACE must never silently restore direct PostgREST access.
revoke all on function public.process_accounting_source_posting(uuid,text,uuid)
  from public, anon, authenticated;

comment on function public.process_accounting_source_posting(uuid,text,uuid) is
  'Internal idempotent source-to-journal processor. Invoke only through accounting triggers or the manager-only pending batch RPC.';
