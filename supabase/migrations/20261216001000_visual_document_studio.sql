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


-- Atomic template save: clearing and setting a default happens in one transaction.
create or replace function public.save_organization_document_template(
  target_organization_id uuid,
  target_template_id uuid,
  template_type text,
  template_name text,
  template_style text,
  template_config jsonb,
  make_default boolean
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  saved_id uuid;
  normalized_config jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'Organization manager required' using errcode = '42501';
  end if;
  if template_config is null
     or jsonb_typeof(template_config) <> 'object'
     or octet_length(template_config::text) > 65536
     or template_config ->> 'documentType' is distinct from template_type
     or template_config ->> 'name' is distinct from template_name
     or template_config ->> 'styleId' is distinct from template_style then
    raise exception 'Invalid document template configuration' using errcode = '22023';
  end if;
  if char_length(trim(template_name)) not between 2 and 80 then
    raise exception 'Template name must contain between 2 and 80 characters' using errcode = '22023';
  end if;
  normalized_config := jsonb_set(template_config, '{isDefault}', to_jsonb(coalesce(make_default, false)), true);

  if target_template_id is not null then
    perform 1
    from public.organization_document_templates
    where id = target_template_id
      and organization_id = target_organization_id
      and document_type = template_type
      and archived_at is null
    for update;
    if not found then
      raise exception 'Template not found or document type cannot be changed' using errcode = 'P0002';
    end if;
    update public.organization_document_templates
    set name = template_name,
        style_id = template_style,
        config = normalized_config,
        is_default = false,
        updated_by = actor_id
    where id = target_template_id and organization_id = target_organization_id
    returning id into saved_id;
  else
    insert into public.organization_document_templates (
      organization_id, document_type, name, style_id, config, is_default, created_by, updated_by
    ) values (
      target_organization_id, template_type, template_name, template_style, normalized_config, false, actor_id, actor_id
    )
    returning id into saved_id;
  end if;

  if coalesce(make_default, false) then
    update public.organization_document_templates
    set is_default = false,
        config = jsonb_set(config, '{isDefault}', 'false'::jsonb, true),
        updated_by = actor_id
    where organization_id = target_organization_id
      and document_type = template_type
      and id <> saved_id
      and is_default
      and archived_at is null;
    update public.organization_document_templates
    set is_default = true,
        config = jsonb_set(config, '{isDefault}', 'true'::jsonb, true),
        updated_by = actor_id
    where id = saved_id and organization_id = target_organization_id;
  end if;

  return saved_id;
end;
$$;

revoke all on function public.save_organization_document_template(uuid, uuid, text, text, text, jsonb, boolean) from public, anon;
grant execute on function public.save_organization_document_template(uuid, uuid, text, text, text, jsonb, boolean) to authenticated;

-- One read-only, RLS-respecting analytics snapshot. Money is grouped only in the
-- organization's base currency; mixed currencies are never added together.
create or replace function public.get_organization_visualization_snapshot(
  target_organization_id uuid,
  from_date date,
  to_date date
)
returns jsonb
language plpgsql
stable
security invoker
set search_path = pg_catalog, public
as $$
declare
  base_currency text;
  monthly_documents jsonb;
  monthly_payments jsonb;
  documents_by_type jsonb;
  documents_by_status jsonb;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_member(target_organization_id) then
    raise exception 'Organization membership required' using errcode = '42501';
  end if;
  if from_date is null or to_date is null or from_date > to_date or to_date - from_date > 731 then
    raise exception 'Invalid analytics date range' using errcode = '22023';
  end if;

  select currency_code into base_currency
  from public.organizations where id = target_organization_id;
  if base_currency is null then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'period', to_char(month_start, 'YYYY-MM'),
    'documents', document_count,
    'invoices', invoice_count,
    'invoice_total_minor', invoice_total_minor,
    'quotes', quote_count
  ) order by month_start), '[]'::jsonb)
  into monthly_documents
  from (
    select months.month_start::date as month_start,
      count(d.id)::integer as document_count,
      count(d.id) filter (where d.document_type = 'invoice' and d.status in ('sent','partially_paid','paid','overdue'))::integer as invoice_count,
      coalesce(sum(d.total_minor) filter (
        where d.document_type = 'invoice'
          and d.status in ('sent','partially_paid','paid','overdue')
          and d.currency = base_currency
      ), 0)::numeric as invoice_total_minor,
      count(d.id) filter (where d.document_type = 'quote')::integer as quote_count
    from generate_series(
      date_trunc('month', from_date)::date,
      date_trunc('month', to_date)::date,
      interval '1 month'
    ) as months(month_start)
    left join public.sales_documents d
      on d.organization_id = target_organization_id
      and d.issue_date between from_date and to_date
      and d.issue_date >= months.month_start::date
      and d.issue_date < (months.month_start + interval '1 month')::date
      and d.archived_at is null
    group by months.month_start
  ) monthly;

  select coalesce(jsonb_agg(jsonb_build_object(
    'period', to_char(month_start, 'YYYY-MM'),
    'amount_minor', amount_minor,
    'payments', payment_count
  ) order by month_start), '[]'::jsonb)
  into monthly_payments
  from (
    select months.month_start::date as month_start,
      coalesce(sum(p.amount_minor), 0)::numeric as amount_minor,
      count(p.id)::integer as payment_count
    from generate_series(
      date_trunc('month', from_date)::date,
      date_trunc('month', to_date)::date,
      interval '1 month'
    ) as months(month_start)
    left join public.sales_payments p
      on p.organization_id = target_organization_id
      and p.payment_date between from_date and to_date
      and p.payment_date >= months.month_start::date
      and p.payment_date < (months.month_start + interval '1 month')::date
      and p.currency = base_currency
    group by months.month_start
  ) monthly;

  select coalesce(jsonb_agg(jsonb_build_object('type', document_type, 'count', total) order by total desc), '[]'::jsonb)
  into documents_by_type
  from (
    select document_type, count(*)::integer as total
    from public.sales_documents
    where organization_id = target_organization_id
      and issue_date between from_date and to_date
      and archived_at is null
    group by document_type
  ) grouped_types;

  select coalesce(jsonb_agg(jsonb_build_object('status', status, 'count', total) order by total desc), '[]'::jsonb)
  into documents_by_status
  from (
    select status, count(*)::integer as total
    from public.sales_documents
    where organization_id = target_organization_id
      and issue_date between from_date and to_date
      and archived_at is null
    group by status
  ) grouped_statuses;

  return jsonb_build_object(
    'currency', base_currency,
    'from_date', from_date,
    'to_date', to_date,
    'monthly_documents', monthly_documents,
    'monthly_payments', monthly_payments,
    'documents_by_type', documents_by_type,
    'documents_by_status', documents_by_status
  );
end;
$$;

revoke all on function public.get_organization_visualization_snapshot(uuid, date, date) from public, anon;
grant execute on function public.get_organization_visualization_snapshot(uuid, date, date) to authenticated;

-- Saved visualization views let each organization retain chart type, style,
-- palette, labels and period without exposing another tenant's configuration.
create table public.organization_visualization_views (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  data_source text not null,
  config jsonb not null,
  revision integer not null default 1,
  is_default boolean not null default false,
  archived_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_visualization_views_name check (char_length(trim(name)) between 2 and 80),
  constraint organization_visualization_views_source check (data_source in (
    'documents_monthly','invoice_amounts_monthly','payments_monthly','documents_by_type','documents_by_status'
  )),
  constraint organization_visualization_views_config check (
    jsonb_typeof(config) = 'object' and octet_length(config::text) <= 32768
  ),
  constraint organization_visualization_views_revision check (revision > 0)
);

create index organization_visualization_views_org_updated_idx
  on public.organization_visualization_views (organization_id, updated_at desc)
  where archived_at is null;

create unique index organization_visualization_views_one_default_idx
  on public.organization_visualization_views (organization_id, data_source)
  where is_default and archived_at is null;

alter table public.organization_visualization_views enable row level security;
grant select, insert, update on public.organization_visualization_views to authenticated;

create policy organization_visualization_views_select_members
  on public.organization_visualization_views
  for select to authenticated
  using (public.is_org_member(organization_id));

create policy organization_visualization_views_insert_managers
  on public.organization_visualization_views
  for insert to authenticated
  with check (
    public.can_manage_org(organization_id)
    and created_by = auth.uid()
    and updated_by = auth.uid()
  );

create policy organization_visualization_views_update_managers
  on public.organization_visualization_views
  for update to authenticated
  using (public.can_manage_org(organization_id))
  with check (public.can_manage_org(organization_id) and updated_by = auth.uid());

create or replace function public.guard_organization_visualization_view_update()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.organization_id <> old.organization_id
     or new.data_source <> old.data_source
     or new.created_by <> old.created_by then
    raise exception 'Visualization view identity is immutable' using errcode = '42501';
  end if;
  new.revision := old.revision + 1;
  new.updated_at := now();
  return new;
end;
$$;

revoke all on function public.guard_organization_visualization_view_update() from public;

create trigger organization_visualization_views_guard_update
before update on public.organization_visualization_views
for each row execute function public.guard_organization_visualization_view_update();

create or replace function public.audit_organization_visualization_view()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  target_row public.organization_visualization_views%rowtype;
  action_name text;
begin
  if tg_op = 'DELETE' then
    target_row := old;
    action_name := 'visualization_view.deleted';
  elsif tg_op = 'INSERT' then
    target_row := new;
    action_name := 'visualization_view.created';
  else
    target_row := new;
    action_name := case
      when old.archived_at is null and new.archived_at is not null then 'visualization_view.archived'
      when old.is_default is distinct from new.is_default and new.is_default then 'visualization_view.defaulted'
      else 'visualization_view.updated'
    end;
  end if;
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    target_row.organization_id, auth.uid(), action_name, 'visualization_view', target_row.id,
    jsonb_build_object('data_source', target_row.data_source, 'revision', target_row.revision, 'is_default', target_row.is_default)
  );
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;

revoke all on function public.audit_organization_visualization_view() from public;

create trigger organization_visualization_views_audit
after insert or update or delete on public.organization_visualization_views
for each row execute function public.audit_organization_visualization_view();

create or replace function public.save_organization_visualization_view(
  target_organization_id uuid,
  target_view_id uuid,
  view_name text,
  view_source text,
  view_config jsonb,
  make_default boolean
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  saved_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'Organization manager required' using errcode = '42501';
  end if;
  if view_config is null or jsonb_typeof(view_config) <> 'object' or octet_length(view_config::text) > 32768 then
    raise exception 'Invalid visualization configuration' using errcode = '22023';
  end if;
  if char_length(trim(view_name)) not between 2 and 80 then
    raise exception 'Visualization name must contain between 2 and 80 characters' using errcode = '22023';
  end if;

  -- Serialize default changes per tenant and source to avoid unique-index races.
  if coalesce(make_default, false) then
    perform pg_advisory_xact_lock(hashtextextended(target_organization_id::text || ':' || view_source, 0));
    update public.organization_visualization_views
    set is_default = false, updated_by = actor_id
    where organization_id = target_organization_id
      and data_source = view_source
      and id is distinct from target_view_id
      and is_default
      and archived_at is null;
  end if;

  if target_view_id is not null then
    perform 1 from public.organization_visualization_views
    where id = target_view_id and organization_id = target_organization_id
      and data_source = view_source and archived_at is null
    for update;
    if not found then
      raise exception 'Visualization view not found or source cannot be changed' using errcode = 'P0002';
    end if;
    update public.organization_visualization_views
    set name = view_name,
        config = view_config,
        is_default = coalesce(make_default, false),
        updated_by = actor_id
    where id = target_view_id and organization_id = target_organization_id
    returning id into saved_id;
  else
    insert into public.organization_visualization_views (
      organization_id, name, data_source, config, is_default, created_by, updated_by
    ) values (
      target_organization_id, view_name, view_source, view_config,
      coalesce(make_default, false), actor_id, actor_id
    )
    returning id into saved_id;
  end if;

  return saved_id;
end;
$$;

revoke all on function public.save_organization_visualization_view(uuid, uuid, text, text, jsonb, boolean) from public, anon;
grant execute on function public.save_organization_visualization_view(uuid, uuid, text, text, jsonb, boolean) to authenticated;


-- Freeze the selected document design at issuance/payment time. Later template edits
-- must never rewrite the appearance contract of an already-issued business record.
alter table public.sales_documents
  add column document_template_id uuid references public.organization_document_templates(id) on delete restrict,
  add column document_template_revision integer,
  add column document_template_snapshot jsonb,
  add constraint sales_documents_template_revision_positive
    check (document_template_revision is null or document_template_revision > 0),
  add constraint sales_documents_template_snapshot_object
    check (document_template_snapshot is null or jsonb_typeof(document_template_snapshot) = 'object');

alter table public.sales_payments
  add column receipt_template_id uuid references public.organization_document_templates(id) on delete restrict,
  add column receipt_template_revision integer,
  add column receipt_template_snapshot jsonb,
  add constraint sales_payments_receipt_template_revision_positive
    check (receipt_template_revision is null or receipt_template_revision > 0),
  add constraint sales_payments_receipt_template_snapshot_object
    check (receipt_template_snapshot is null or jsonb_typeof(receipt_template_snapshot) = 'object');

create or replace function public.capture_sales_document_template()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  selected_template public.organization_document_templates%rowtype;
begin
  if old.document_template_snapshot is not null then
    if new.document_template_id is distinct from old.document_template_id
       or new.document_template_revision is distinct from old.document_template_revision
       or new.document_template_snapshot is distinct from old.document_template_snapshot then
      raise exception 'Issued document template snapshot is immutable' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.document_template_revision is distinct from old.document_template_revision
     or new.document_template_snapshot is distinct from old.document_template_snapshot then
    raise exception 'Document template revision and snapshot are assigned by the issuance workflow' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status = 'draft'
     and new.document_template_id is distinct from old.document_template_id then
    if new.document_template_id is not null then
      select * into selected_template
      from public.organization_document_templates
      where id = new.document_template_id
        and organization_id = new.organization_id
        and document_type = new.document_type
        and archived_at is null;
      if not found then
        raise exception 'Selected document template is unavailable for this document type' using errcode = '23514';
      end if;
    end if;
    return new;
  end if;

  if old.status <> 'draft' and new.document_template_id is distinct from old.document_template_id then
    raise exception 'A document template can only be selected while the document is a draft' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status in ('sent','accepted','partially_paid','paid','overdue') then
    if new.document_template_id is not null then
      select * into selected_template
      from public.organization_document_templates
      where id = new.document_template_id
        and organization_id = new.organization_id
        and document_type = new.document_type
        and archived_at is null
      for share;
      if not found then
        raise exception 'Selected document template is unavailable for issuance' using errcode = '23514';
      end if;
    else
      select * into selected_template
      from public.organization_document_templates
      where organization_id = new.organization_id
        and document_type = new.document_type
        and is_default
        and archived_at is null
      for share;
    end if;
    if found then
      new.document_template_id := selected_template.id;
      new.document_template_revision := selected_template.revision;
      new.document_template_snapshot := selected_template.config;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.capture_sales_document_template() from public;

create trigger sales_documents_capture_template
before update on public.sales_documents
for each row execute function public.capture_sales_document_template();

create or replace function public.clear_untrusted_sales_document_template()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.document_template_id := null;
  new.document_template_revision := null;
  new.document_template_snapshot := null;
  return new;
end;
$$;

revoke all on function public.clear_untrusted_sales_document_template() from public;

create trigger sales_documents_clear_untrusted_template
before insert on public.sales_documents
for each row execute function public.clear_untrusted_sales_document_template();


create or replace function public.capture_payment_receipt_template()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  selected_template public.organization_document_templates%rowtype;
begin
  new.receipt_template_id := null;
  new.receipt_template_revision := null;
  new.receipt_template_snapshot := null;
  select * into selected_template
  from public.organization_document_templates
  where organization_id = new.organization_id
    and document_type = 'receipt'
    and is_default
    and archived_at is null
  for share;
  if found then
    new.receipt_template_id := selected_template.id;
    new.receipt_template_revision := selected_template.revision;
    new.receipt_template_snapshot := selected_template.config;
  end if;
  return new;
end;
$$;

revoke all on function public.capture_payment_receipt_template() from public;

create trigger sales_payments_capture_receipt_template
before insert on public.sales_payments
for each row execute function public.capture_payment_receipt_template();

create or replace function public.guard_payment_receipt_template_snapshot()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  if new.receipt_template_id is distinct from old.receipt_template_id
     or new.receipt_template_revision is distinct from old.receipt_template_revision
     or new.receipt_template_snapshot is distinct from old.receipt_template_snapshot then
    raise exception 'Payment receipt template snapshot is immutable' using errcode = '42501';
  end if;
  return new;
end;
$$;

revoke all on function public.guard_payment_receipt_template_snapshot() from public;

create trigger sales_payments_guard_receipt_template
before update on public.sales_payments
for each row execute function public.guard_payment_receipt_template_snapshot();


-- Contract templates are frozen when a draft becomes active, just like issued sales documents.
alter table public.contracts
  add column document_template_id uuid references public.organization_document_templates(id) on delete restrict,
  add column document_template_revision integer,
  add column document_template_snapshot jsonb,
  add constraint contracts_template_revision_positive
    check (document_template_revision is null or document_template_revision > 0),
  add constraint contracts_template_snapshot_object
    check (document_template_snapshot is null or jsonb_typeof(document_template_snapshot) = 'object');

create or replace function public.clear_untrusted_contract_template()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.document_template_id := null;
  new.document_template_revision := null;
  new.document_template_snapshot := null;
  return new;
end;
$$;

revoke all on function public.clear_untrusted_contract_template() from public;

create trigger contracts_clear_untrusted_template
before insert on public.contracts
for each row execute function public.clear_untrusted_contract_template();

create or replace function public.capture_contract_template()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
declare
  selected_template public.organization_document_templates%rowtype;
begin
  if old.document_template_snapshot is not null then
    if new.document_template_id is distinct from old.document_template_id
       or new.document_template_revision is distinct from old.document_template_revision
       or new.document_template_snapshot is distinct from old.document_template_snapshot then
      raise exception 'Active contract template snapshot is immutable' using errcode = '42501';
    end if;
    return new;
  end if;

  if new.document_template_revision is distinct from old.document_template_revision
     or new.document_template_snapshot is distinct from old.document_template_snapshot then
    raise exception 'Contract template revision and snapshot are assigned by the activation workflow' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status = 'draft'
     and new.document_template_id is distinct from old.document_template_id then
    if new.document_template_id is not null then
      select * into selected_template
      from public.organization_document_templates
      where id = new.document_template_id
        and organization_id = new.organization_id
        and document_type = 'contract'
        and archived_at is null;
      if not found then
        raise exception 'Selected contract template is unavailable' using errcode = '23514';
      end if;
    end if;
    return new;
  end if;

  if old.status <> 'draft' and new.document_template_id is distinct from old.document_template_id then
    raise exception 'A contract template can only be selected while the contract is a draft' using errcode = '42501';
  end if;

  if old.status = 'draft' and new.status = 'active' then
    if new.document_template_id is not null then
      select * into selected_template
      from public.organization_document_templates
      where id = new.document_template_id
        and organization_id = new.organization_id
        and document_type = 'contract'
        and archived_at is null
      for share;
      if not found then
        raise exception 'Selected contract template is unavailable for activation' using errcode = '23514';
      end if;
    else
      select * into selected_template
      from public.organization_document_templates
      where organization_id = new.organization_id
        and document_type = 'contract'
        and is_default
        and archived_at is null
      for share;
    end if;
    if found then
      new.document_template_id := selected_template.id;
      new.document_template_revision := selected_template.revision;
      new.document_template_snapshot := selected_template.config;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.capture_contract_template() from public;

create trigger contracts_capture_template
before update on public.contracts
for each row execute function public.capture_contract_template();
