-- Store native, re-editable Image Studio scene templates in the private organization vault.
update storage.buckets
set allowed_mime_types = array['image/png','image/jpeg','image/webp','application/pdf','application/json']::text[]
where id = 'organization-brand-assets';

alter table public.organization_document_assets
  drop constraint if exists organization_document_assets_category_check,
  drop constraint if exists organization_document_assets_mime_type_check,
  drop constraint if exists organization_document_assets_category_mime;

alter table public.organization_document_assets
  add constraint organization_document_assets_category_check
    check (category in ('logo', 'signature', 'stamp', 'background', 'other', 'project')),
  add constraint organization_document_assets_mime_type_check
    check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf', 'application/json')),
  add constraint organization_document_assets_category_mime
    check (
      (category = 'project' and mime_type = 'application/json')
      or (category = 'background' and mime_type in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf'))
      or (category in ('logo', 'signature', 'stamp', 'other') and mime_type in ('image/png', 'image/jpeg', 'image/webp'))
    );

-- Bucket-level allowed_mime_types is the supported upload restriction; leave the
-- Supabase-managed storage.objects schema and global constraints untouched.

alter table public.organization_document_assets
  drop constraint if exists organization_document_assets_storage_path_scope;

alter table public.organization_document_assets
  add constraint organization_document_assets_storage_path_scope
    check (storage_path ~ ('^' || organization_id::text || '/[0-9a-f-]{36}[.](png|jpg|webp|pdf|json)$'));
