-- Restrict the restoration RPC to authenticated sessions in one prepared statement.
do $$
begin
  revoke all on function public.register_docx_document_restore_atomic(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text) from public, anon;
  grant execute on function public.register_docx_document_restore_atomic(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text) to authenticated;
end;
$$;
