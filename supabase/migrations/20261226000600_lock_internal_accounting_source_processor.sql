-- Keep the single-source processor internal. Triggers and the manager-only
-- batch processor execute it under their SECURITY DEFINER owner context.
revoke all on function public.process_accounting_source_posting(uuid,text,uuid)
  from public, anon, authenticated;
comment on function public.process_accounting_source_posting(uuid,text,uuid) is
  'Internal idempotent source-to-journal processor. Invoke through accounting triggers or the manager-only pending batch RPC.';
