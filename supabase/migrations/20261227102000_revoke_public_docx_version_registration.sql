-- Restrict execution of the privileged DOCX version registration function.
revoke all on function public.register_docx_document_version_atomic(uuid,uuid,uuid,uuid,text,text,bigint,text) from public, anon;
