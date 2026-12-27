-- Allow authenticated organization members to register a new DOCX version.
grant execute on function public.register_docx_document_version_atomic(uuid,uuid,uuid,uuid,text,text,bigint,text) to authenticated;
