-- Preserve native editable Stamp Studio designs alongside their private raster preview.
-- Imported raster-only stamps remain compatible with a NULL design_json value.

alter table public.stamp_assets add column if not exists design_json jsonb;

alter table public.stamp_assets drop constraint if exists stamp_assets_design_json_valid;
alter table public.stamp_assets add constraint stamp_assets_design_json_valid check (
  design_json is null
  or (jsonb_typeof(design_json) = 'object' and pg_column_size(design_json) <= 262144)
);

comment on column public.stamp_assets.design_json is
  'Validated native Pactora stamp design JSON for future editing; null for imported raster assets.';
