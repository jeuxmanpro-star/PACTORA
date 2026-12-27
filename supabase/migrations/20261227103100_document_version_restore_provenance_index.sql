-- Efficiently resolve provenance links in document version history.
create index if not exists document_versions_restored_from_idx
  on public.document_versions (restored_from_version_id)
  where restored_from_version_id is not null;
