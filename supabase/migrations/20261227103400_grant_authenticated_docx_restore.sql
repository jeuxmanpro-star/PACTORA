-- Permit authenticated sessions; the function enforces active membership and role.
grant execute on function public.register_docx_document_restore_atomic(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text) to authenticated;
