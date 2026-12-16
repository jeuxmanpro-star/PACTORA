-- Structured metadata for a searchable, filterable private document library.
-- Metadata is mutable; document_versions and their storage objects remain immutable.

create or replace function public.document_tags_are_valid(input_tags text[])
returns boolean
language sql
immutable
parallel safe
set search_path = pg_catalog
as $$
  select coalesce(
    cardinality(input_tags) <= 12
    and array_position(input_tags, null) is null
    and not exists (
      select 1
      from unnest(input_tags) as tag
      where char_length(btrim(tag)) not between 1 and 32
    ),
    false
  );
$$;

revoke all on function public.document_tags_are_valid(text[]) from public;
grant execute on function public.document_tags_are_valid(text[]) to authenticated;

alter table public.documents
  add column if not exists folder_name text,
  add column if not exists reference_code text,
  add column if not exists tags text[] not null default '{}';

alter table public.documents
  add constraint documents_folder_name_length
    check (folder_name is null or char_length(btrim(folder_name)) between 1 and 80),
  add constraint documents_reference_code_length
    check (reference_code is null or char_length(btrim(reference_code)) between 1 and 64),
  add constraint documents_tags_valid
    check (public.document_tags_are_valid(tags));

create index documents_org_folder_idx
  on public.documents (organization_id, folder_name, updated_at desc)
  where status = 'active' and folder_name is not null;

create index documents_tags_gin_idx
  on public.documents using gin (tags);

grant update (folder_name, reference_code, tags) on public.documents to authenticated;
