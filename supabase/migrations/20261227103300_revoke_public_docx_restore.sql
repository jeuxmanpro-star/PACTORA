-- Keep the privileged restoration RPC unavailable to anonymous/public callers.
revoke all on function public.register_docx_document_restore_atomic(uuid,uuid,uuid,uuid,uuid,text,text,bigint,text) from public, anon;
