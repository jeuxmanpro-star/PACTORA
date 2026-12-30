-- Serialize version numbering and restores per organization/category.
-- This prevents concurrent edits from calculating the same MAX(version) + 1.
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

  perform pg_advisory_xact_lock(
    hashtextextended(old.organization_id::text || ':' || old.category, 0)
  );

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

  perform pg_advisory_xact_lock(
    hashtextextended(p_organization_id::text || ':' || p_category, 0)
  );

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

revoke all on function public.snapshot_organization_document_template() from public, anon, authenticated;
revoke all on function public.restore_organization_document_template_version(uuid, text, uuid) from public, anon;
grant execute on function public.restore_organization_document_template_version(uuid, text, uuid) to authenticated;
