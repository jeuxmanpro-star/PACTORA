-- Keep native vector-logo projects separate from Image Studio scene projects.
-- Both are private JSON assets, but each editor has its own versioned validator.
alter table public.organization_document_assets
  drop constraint if exists organization_document_assets_category_check,
  drop constraint if exists organization_document_assets_category_mime;

alter table public.organization_document_assets
  add constraint organization_document_assets_category_check
    check (category in ('logo', 'signature', 'stamp', 'background', 'other', 'project', 'logo_project')),
  add constraint organization_document_assets_category_mime
    check (
      (category in ('project', 'logo_project') and mime_type = 'application/json')
      or (category = 'background' and mime_type in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf'))
      or (category in ('logo', 'signature', 'stamp', 'other') and mime_type in ('image/png', 'image/jpeg', 'image/webp'))
    );
