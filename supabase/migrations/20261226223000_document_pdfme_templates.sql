alter table public.organization_document_templates
  add column template_name text,
  add column custom_template jsonb;

alter table public.organization_document_templates
  add constraint organization_document_templates_name_length
    check (template_name is null or char_length(template_name) between 3 and 100),
  add constraint organization_document_templates_custom_size
    check (custom_template is null or pg_column_size(custom_template) <= 262144),
  add constraint organization_document_templates_custom_shape
    check (custom_template is null or (
      jsonb_typeof(custom_template) = 'object'
      and custom_template ? 'basePdf'
      and jsonb_typeof(custom_template->'schemas') = 'array'
      and jsonb_array_length(custom_template->'schemas') between 1 and 100
    ));

grant insert (organization_id, category, template_id, updated_by, template_name, custom_template)
  on public.organization_document_templates to authenticated;
grant update (template_id, template_name, custom_template, updated_by, updated_at)
  on public.organization_document_templates to authenticated;
