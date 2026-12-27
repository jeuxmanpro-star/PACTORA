-- Preserve the exact immutable source version when a DOCX revision is restored.
alter table public.document_versions
  add column if not exists restored_from_version_id uuid
  references public.document_versions(id) on delete restrict;
