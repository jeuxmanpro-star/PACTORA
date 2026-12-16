-- Tenant-scoped, versioned document templates for the visual design studio.
-- Templates are specific to a document family; an invoice layout cannot be applied to a receipt.

create table public.organization_document_templates (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  document_type text not null,
  name text not null,
  style_id text not null,
  config jsonb not null,
  revision integer not null default 1,
  is_default boolean not null default false,
  archived_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_document_templates_type check (document_type in (
    'invoice','quote','proforma','credit_note','receipt','purchase_order','delivery_note',
    'contract','account_statement','payment_reminder','expense_voucher','goods_receipt',
    'service_report','certificate','letter','report'
  )),
  constraint organization_document_templates_style check (style_id in (
    'ledger','proposal','proforma','credit','thermal','procurement','logistics','legal',
    'statement','letter','voucher','report','certificate','minimal','editorial','bold'
  )),
  constraint organization_document_templates_name check (char_length(trim(name)) between 2 and 80),
  constraint organization_document_templates_revision check (revision > 0),
  constraint organization_document_templates_config_object check (jsonb_typeof(config) = 'object'),
  constraint organization_document_templates_config_size check (octet_length(config::text) <= 65536),
  constraint organization_document_templates_config_identity check (
    config ->> 'documentType' = document_type
    and config ->> 'name' = name
    and config ->> 'styleId' = style_id
  ),
  constraint organization_document_templates_id_org_unique unique (id, organization_id)
);

create index organization_document_templates_org_type_updated_idx
  on public.organization_document_templates (organization_id, document_type, updated_at desc)
  where archived_at is null;

create unique index organization_document_templates_one_default_idx
  on public.organization_document_templates (organization_id, document_type)
  where is_default and archived_at is null;

alter table public.organization_document_templates enable row level security;

grant select, insert, update on public.organization_document_templates to authenticated;

create policy organization_document_templates_select_members
  on public.organization_document_templates
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy organization_document_templates_insert_managers
  on public.organization_document_templates
  for insert to authenticated
  with check (
    public.can_manage_org(organization_id)
    and created_by = auth.uid()
    and updated_by = auth.uid()
  );

create policy organization_document_templates_update_managers
  on public.organization_document_templates
  for update to authenticated
  using (public.can_manage_org(organization_id))
  with check (
    public.can_manage_org(organization_id)
    and created_by = (select t.created_by from public.organization_document_templates t where t.id = id)
    and updated_by = auth.uid()
  );

create or replace function public.guard_organization_document_template_update()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  if new.organization_id <> old.organization_id
     or new.document_type <> old.document_type
     or new.created_by <> old.created_by then
    raise exception 'Document template identity is immutable' using errcode = '42501';
  end if;
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.guard_organization_document_template_update() from public;

create trigger organization_document_templates_guard_update
before update on public.organization_document_templates
for each row execute function public.guard_organization_document_template_update();

create or replace function public.audit_organization_document_template()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  target_row public.organization_document_templates%rowtype;
  action_name text;
begin
  if tg_op = 'DELETE' then
    target_row := old;
    action_name := 'document_template.deleted';
  elsif tg_op = 'INSERT' then
    target_row := new;
    action_name := 'document_template.created';
  else
    target_row := new;
    action_name := case
      when old.archived_at is null and new.archived_at is not null then 'document_template.archived'
      when old.is_default is distinct from new.is_default and new.is_default then 'document_template.defaulted'
      else 'document_template.updated'
    end;
  end if;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_row.organization_id,
    auth.uid(),
    action_name,
    'document_template',
    target_row.id,
    jsonb_build_object(
      'document_type', target_row.document_type,
      'style_id', target_row.style_id,
      'revision', target_row.revision,
      'is_default', target_row.is_default
    )
  );

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.audit_organization_document_template() from public;

create trigger organization_document_templates_audit
after insert or update or delete on public.organization_document_templates
for each row execute function public.audit_organization_document_template();
