create table public.organization_document_templates (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null check (category in ('invoice','receipt','quote','purchase_order','deposit_slip','voucher','coupon','administrative','delivery_note')),
  template_id text not null check (char_length(template_id) between 3 and 100),
  updated_by uuid not null references auth.users(id) on delete restrict,
  updated_at timestamptz not null default now(),
  primary key (organization_id, category)
);
alter table public.organization_document_templates enable row level security;
revoke all on public.organization_document_templates from anon, authenticated;
grant select on public.organization_document_templates to authenticated;
grant insert (organization_id, category, template_id, updated_by) on public.organization_document_templates to authenticated;
grant update (template_id, updated_by, updated_at) on public.organization_document_templates to authenticated;
create policy organization_document_templates_read_members on public.organization_document_templates
for select to authenticated using (public.is_org_member(organization_id));
create policy organization_document_templates_insert_managers on public.organization_document_templates
for insert to authenticated with check (public.can_manage_org(organization_id) and updated_by = auth.uid());
create policy organization_document_templates_update_managers on public.organization_document_templates
for update to authenticated using (public.can_manage_org(organization_id))
with check (public.can_manage_org(organization_id) and updated_by = auth.uid());
create trigger organization_document_templates_set_updated_at
before update on public.organization_document_templates
for each row execute function public.set_updated_at();
