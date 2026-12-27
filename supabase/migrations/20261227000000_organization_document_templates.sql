-- Shared organization templates used by the PDF Studio and its immutable history.
create table if not exists public.organization_document_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null check (category in (
    'invoice','receipt','quote','purchase_order','deposit_slip',
    'voucher','coupon','administrative','delivery_note'
  )),
  template_id text not null check (char_length(template_id) between 3 and 100),
  template_name text,
  custom_template jsonb,
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  unique (organization_id, category),
  constraint organization_document_templates_name_length
    check (template_name is null or char_length(template_name) between 3 and 100),
  constraint organization_document_templates_custom_size
    check (custom_template is null or pg_column_size(custom_template) <= 262144),
  constraint organization_document_templates_custom_shape
    check (custom_template is null or (
      jsonb_typeof(custom_template) = 'object'
      and custom_template ? 'basePdf'
      and jsonb_typeof(custom_template->'schemas') = 'array'
      and jsonb_array_length(custom_template->'schemas') between 1 and 100
    )),
  constraint organization_document_templates_custom_identity
    check (
      (custom_template is null and template_name is null)
      or (custom_template is not null and template_id = 'custom-pdfme' and template_name is not null)
    )
);

create index if not exists organization_document_templates_org_category_idx
  on public.organization_document_templates (organization_id, category);

alter table public.organization_document_templates enable row level security;
revoke all on public.organization_document_templates from public, anon;
grant select, insert, update on public.organization_document_templates to authenticated;

drop policy if exists organization_document_templates_read_members on public.organization_document_templates;
create policy organization_document_templates_read_members
  on public.organization_document_templates for select to authenticated
  using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_document_templates.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
    )
  );

drop policy if exists organization_document_templates_insert_managers on public.organization_document_templates;
create policy organization_document_templates_insert_managers
  on public.organization_document_templates for insert to authenticated
  with check (
    updated_by = auth.uid()
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_document_templates.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
        and m.role in ('owner','admin','manager')
    )
  );

drop policy if exists organization_document_templates_update_managers on public.organization_document_templates;
create policy organization_document_templates_update_managers
  on public.organization_document_templates for update to authenticated
  using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_document_templates.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
        and m.role in ('owner','admin','manager')
    )
  )
  with check (
    updated_by = auth.uid()
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_document_templates.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
        and m.role in ('owner','admin','manager')
    )
  );

create or replace function public.touch_organization_document_template_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.touch_organization_document_template_updated_at() from public, anon, authenticated;

drop trigger if exists organization_document_templates_touch_updated_at on public.organization_document_templates;
create trigger organization_document_templates_touch_updated_at
before update on public.organization_document_templates
for each row execute function public.touch_organization_document_template_updated_at();
