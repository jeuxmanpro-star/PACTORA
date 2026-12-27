create table public.organization_document_template_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  category text not null check (category in ('invoice','receipt','quote','purchase_order','deposit_slip','voucher','coupon','administrative','delivery_note')),
  version integer not null check (version > 0),
  template_id text not null check (char_length(template_id) between 3 and 100),
  template_name text,
  custom_template jsonb,
  changed_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (organization_id, category, version),
  constraint organization_document_template_versions_name_length
    check (template_name is null or char_length(template_name) between 3 and 100),
  constraint organization_document_template_versions_custom_size
    check (custom_template is null or pg_column_size(custom_template) <= 262144),
  constraint organization_document_template_versions_custom_shape
    check (custom_template is null or (
      jsonb_typeof(custom_template) = 'object'
      and custom_template ? 'basePdf'
      and jsonb_typeof(custom_template->'schemas') = 'array'
      and jsonb_array_length(custom_template->'schemas') between 1 and 100
    ))
);

create index organization_document_template_versions_history_idx
  on public.organization_document_template_versions (organization_id, category, version desc);

alter table public.organization_document_template_versions enable row level security;
revoke all on public.organization_document_template_versions from public, anon, authenticated;
grant select on public.organization_document_template_versions to authenticated;

create policy organization_document_template_versions_read_members
  on public.organization_document_template_versions
  for select to authenticated
  using (public.is_org_member(organization_id));

create or replace function public.snapshot_organization_document_template()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  next_version integer;
begin
  if tg_op = 'UPDATE'
    and old.template_id is not distinct from new.template_id
    and old.template_name is not distinct from new.template_name
    and old.custom_template is not distinct from new.custom_template then
    return new;
  end if;

  select coalesce(max(version), 0) + 1
    into next_version
    from public.organization_document_template_versions
    where organization_id = old.organization_id
      and category = old.category;

  insert into public.organization_document_template_versions (
    organization_id, category, version, template_id, template_name,
    custom_template, changed_by
  ) values (
    old.organization_id, old.category, next_version, old.template_id,
    old.template_name, old.custom_template, coalesce(auth.uid(), old.updated_by)
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.snapshot_organization_document_template() from public, anon, authenticated;

create trigger organization_document_templates_snapshot_before_update
before update of template_id, template_name, custom_template or delete
on public.organization_document_templates
for each row
execute function public.snapshot_organization_document_template();

create or replace function public.restore_organization_document_template_version(
  p_organization_id uuid,
  p_category text,
  p_version_id uuid
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  selected_version public.organization_document_template_versions%rowtype;
  current_user_id uuid := auth.uid();
begin
  if current_user_id is null or not public.can_manage_org(p_organization_id) then
    raise exception 'Not authorized to restore document templates' using errcode = '42501';
  end if;

  select *
    into selected_version
    from public.organization_document_template_versions
    where id = p_version_id
      and organization_id = p_organization_id
      and category = p_category;

  if not found then
    raise exception 'Document template version not found';
  end if;

  update public.organization_document_templates
    set template_id = selected_version.template_id,
        template_name = selected_version.template_name,
        custom_template = selected_version.custom_template,
        updated_by = current_user_id
    where organization_id = p_organization_id
      and category = p_category;

  if not found then
    insert into public.organization_document_templates (
      organization_id, category, template_id, template_name,
      custom_template, updated_by
    ) values (
      p_organization_id, p_category, selected_version.template_id,
      selected_version.template_name, selected_version.custom_template,
      current_user_id
    );
  end if;
end;
$$;

revoke all on function public.restore_organization_document_template_version(uuid, text, uuid) from public, anon;
grant execute on function public.restore_organization_document_template_version(uuid, text, uuid) to authenticated;
