-- Native stamp designs can embed small base64 images. Keep the database cap aligned
-- with STAMP_MAX_DESIGN_JSON_LENGTH (12 MB) while preserving an object-only payload.
alter table public.stamp_assets drop constraint if exists stamp_assets_design_json_valid;
alter table public.stamp_assets add constraint stamp_assets_design_json_valid check (
  design_json is null
  or (jsonb_typeof(design_json) = 'object' and pg_column_size(design_json) <= 12000000)
);
