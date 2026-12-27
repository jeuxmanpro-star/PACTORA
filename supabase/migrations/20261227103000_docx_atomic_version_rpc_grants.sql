-- Keep the DOCX version RPC callable only by authenticated users.
-- A single DO statement keeps this migration compatible with prepared execution.
do $$
begin
  revoke all on function public.register_docx_document_version_atomic(uuid,uuid,uuid,uuid,text,text,bigint,text) from public, anon;
  grant execute on function public.register_docx_document_version_atomic(uuid,uuid,uuid,uuid,text,text,bigint,text) to authenticated;
end;
$$;
