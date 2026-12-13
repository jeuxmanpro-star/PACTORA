-- PACTORA commercial core: contacts, quotes/invoices, line items and immutable payments.
-- Apply after 20261213000100_initial_workspace_foundation.sql.

create or replace function public.can_manage_org(target_org_id uuid)
returns boolean language sql stable security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_org_id and m.user_id = auth.uid()
      and m.status = 'active' and m.role in ('owner', 'admin', 'manager')
  );
$$;
revoke all on function public.can_manage_org(uuid) from public;
grant execute on function public.can_manage_org(uuid) to authenticated;

create table public.business_contacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  kind text not null,
  display_name text not null,
  email text,
  phone text,
  tax_identifier text,
  address text,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint business_contacts_kind check (kind in ('customer', 'supplier', 'both')),
  constraint business_contacts_name check (char_length(trim(display_name)) between 2 and 180),
  constraint business_contacts_email check (email is null or char_length(email) <= 254),
  constraint business_contacts_phone check (phone is null or char_length(phone) <= 40),
  constraint business_contacts_tax_identifier check (tax_identifier is null or char_length(tax_identifier) <= 80),
  constraint business_contacts_notes check (notes is null or char_length(notes) <= 5000)
);
create unique index business_contacts_id_org_unique on public.business_contacts (id, organization_id);
create index business_contacts_org_kind_idx on public.business_contacts (organization_id, kind) where archived_at is null;
create index business_contacts_org_name_idx on public.business_contacts (organization_id, lower(display_name));

create table public.sales_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  contact_id uuid,
  document_number text not null,
  document_type text not null,
  status text not null default 'draft',
  issue_date date not null default current_date,
  due_date date,
  currency varchar(3) not null default 'XOF',
  subtotal_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint sales_documents_contact_org_fk foreign key (contact_id, organization_id)
    references public.business_contacts(id, organization_id) on delete restrict,
  constraint sales_documents_number_unique unique (organization_id, document_number),
  constraint sales_documents_number_length check (char_length(trim(document_number)) between 1 and 80),
  constraint sales_documents_id_org_unique unique (id, organization_id),
  constraint sales_documents_id_org_currency_unique unique (id, organization_id, currency),
  constraint sales_documents_type check (document_type in ('quote', 'invoice', 'proforma', 'credit_note', 'purchase_order', 'delivery_note')),
  constraint sales_documents_status check (status in ('draft', 'sent', 'accepted', 'rejected', 'partially_paid', 'paid', 'overdue', 'void')),
  constraint sales_documents_currency check (currency ~ '^[A-Z]{3}$'),
  constraint sales_documents_amounts check (subtotal_minor >= 0 and tax_minor >= 0 and total_minor >= 0 and total_minor = subtotal_minor + tax_minor),
  constraint sales_documents_dates check (due_date is null or due_date >= issue_date),
  constraint sales_documents_notes check (notes is null or char_length(notes) <= 10000)
);
create index sales_documents_org_date_idx on public.sales_documents (organization_id, issue_date desc);
create index sales_documents_contact_idx on public.sales_documents (organization_id, contact_id);

create table public.sales_document_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  sales_document_id uuid not null,
  position integer not null,
  description text not null,
  quantity numeric(14,3) not null,
  unit_price_minor bigint not null,
  tax_rate numeric(6,3) not null default 0,
  line_subtotal_minor bigint not null default 0,
  line_tax_minor bigint not null default 0,
  line_total_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  constraint sales_document_lines_document_org_fk foreign key (sales_document_id, organization_id)
    references public.sales_documents(id, organization_id) on delete restrict,
  constraint sales_document_lines_position unique (sales_document_id, position),
  constraint sales_document_lines_position_positive check (position > 0),
  constraint sales_document_lines_description check (char_length(trim(description)) between 1 and 500),
  constraint sales_document_lines_quantity check (quantity > 0 and quantity <= 1000000),
  constraint sales_document_lines_price check (unit_price_minor between 0 and 9007199254740991 and line_subtotal_minor >= 0 and line_tax_minor >= 0 and line_total_minor = line_subtotal_minor + line_tax_minor),
  constraint sales_document_lines_tax check (tax_rate between 0 and 100)
);
create index sales_document_lines_parent_idx on public.sales_document_lines (sales_document_id, position);

create table public.sales_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  sales_document_id uuid not null,
  amount_minor bigint not null,
  currency varchar(3) not null,
  payment_date date not null default current_date,
  method text not null,
  reference text,
  notes text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint sales_payments_document_org_currency_fk foreign key (sales_document_id, organization_id, currency)
    references public.sales_documents(id, organization_id, currency) on delete restrict,
  constraint sales_payments_amount check (amount_minor > 0),
  constraint sales_payments_currency check (currency ~ '^[A-Z]{3}$'),
  constraint sales_payments_method check (method in ('cash', 'bank_transfer', 'mobile_money', 'card', 'cheque', 'other')),
  constraint sales_payments_reference check (reference is null or char_length(reference) <= 160),
  constraint sales_payments_notes check (notes is null or char_length(notes) <= 2000)
);
create index sales_payments_document_idx on public.sales_payments (sales_document_id, payment_date desc);

-- Derive all monetary line values in the database; clients cannot submit totals.
create or replace function public.calculate_sales_document_line()
returns trigger language plpgsql
set search_path = pg_catalog, public
as $$
begin
  new.line_subtotal_minor := round(new.quantity * new.unit_price_minor)::bigint;
  new.line_tax_minor := round(new.line_subtotal_minor * new.tax_rate / 100)::bigint;
  new.line_total_minor := new.line_subtotal_minor + new.line_tax_minor;
  return new;
end;
$$;

create or replace function public.refresh_sales_document_totals(target_document_id uuid)
returns void language sql security definer
set search_path = pg_catalog, public
as $$
  update public.sales_documents d
  set subtotal_minor = totals.subtotal_minor,
      tax_minor = totals.tax_minor,
      total_minor = totals.subtotal_minor + totals.tax_minor
  from (
    select coalesce(sum(l.line_subtotal_minor), 0)::bigint as subtotal_minor,
           coalesce(sum(l.line_tax_minor), 0)::bigint as tax_minor
    from public.sales_document_lines l
    where l.sales_document_id = target_document_id
  ) totals
  where d.id = target_document_id;
$$;

create or replace function public.sync_sales_document_totals()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_sales_document_totals(old.sales_document_id);
    return old;
  end if;
  if tg_op = 'UPDATE' and old.sales_document_id <> new.sales_document_id then
    perform public.refresh_sales_document_totals(old.sales_document_id);
  end if;
  perform public.refresh_sales_document_totals(new.sales_document_id);
  return new;
end;
$$;

revoke all on function public.refresh_sales_document_totals(uuid) from public;
revoke all on function public.sync_sales_document_totals() from public;
revoke all on function public.calculate_sales_document_line() from public;

create trigger sales_document_lines_calculate
before insert or update on public.sales_document_lines
for each row execute function public.calculate_sales_document_line();
create trigger sales_document_lines_sync_totals
after insert or update or delete on public.sales_document_lines
for each row execute function public.sync_sales_document_totals();

create or replace function public.validate_sales_document_status_transition()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  paid_amount bigint;
  has_lines boolean;
begin
  if new.status = old.status then return new; end if;

  if not (
    (old.status = 'draft' and new.status in ('sent', 'void'))
    or (old.status = 'sent' and new.status in ('accepted', 'rejected', 'partially_paid', 'paid', 'void', 'overdue'))
    or (old.status = 'accepted' and new.status in ('partially_paid', 'paid', 'void', 'overdue'))
    or (old.status = 'partially_paid' and new.status in ('paid', 'void', 'overdue'))
    or (old.status = 'overdue' and new.status in ('partially_paid', 'paid', 'void'))
    or (old.status = 'rejected' and new.status = 'void')
  ) then
    raise exception 'Invalid sales document status transition' using errcode = '23514';
  end if;

  if new.status = 'sent' then
    select exists(select 1 from public.sales_document_lines l where l.sales_document_id = new.id) into has_lines;
    if not has_lines then
      raise exception 'A document needs at least one line before sending' using errcode = '23514';
    end if;
  end if;

  if new.status in ('partially_paid', 'paid', 'overdue') and new.document_type <> 'invoice' then
    raise exception 'Only invoices can enter payment-related statuses' using errcode = '23514';
  end if;

  if new.status in ('partially_paid', 'paid', 'overdue') then
    select coalesce(sum(p.amount_minor), 0)::bigint into paid_amount
    from public.sales_payments p where p.sales_document_id = new.id;
    if new.status = 'partially_paid' and not (paid_amount > 0 and paid_amount < new.total_minor) then
      raise exception 'Partial payment status must match the recorded payment total' using errcode = '23514';
    end if;
    if new.status = 'paid' and not (new.total_minor > 0 and paid_amount >= new.total_minor) then
      raise exception 'A document can be paid only after its total has been recorded' using errcode = '23514';
    end if;
    if new.status = 'overdue' and not (coalesce(new.due_date < current_date, false) and paid_amount < new.total_minor) then
      raise exception 'Only unpaid documents past their due date can be overdue' using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;
revoke all on function public.validate_sales_document_status_transition() from public;
create trigger sales_documents_validate_status
before update of status on public.sales_documents
for each row execute function public.validate_sales_document_status_transition();

create or replace function public.audit_sales_document_status_change()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status is distinct from old.status then
    insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
    values (
      new.organization_id,
      auth.uid(),
      'sales_document.status_changed',
      'sales_document',
      new.id,
      jsonb_build_object('from', old.status, 'to', new.status)
    );
  end if;
  return new;
end;
$$;
revoke all on function public.audit_sales_document_status_change() from public;
create trigger sales_documents_audit_status_change
after update of status on public.sales_documents
for each row execute function public.audit_sales_document_status_change();


-- Serialize payment posting per document and prevent cumulative overpayment.
create or replace function public.validate_sales_payment_insert()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  document_total bigint;
  document_status text;
  document_type text;
  already_paid numeric;
begin
  select d.total_minor, d.status, d.document_type
    into document_total, document_status, document_type
  from public.sales_documents d
  where d.id = new.sales_document_id
    and d.organization_id = new.organization_id
  for update;

  if not found then
    raise exception 'Sales document not found' using errcode = '23503';
  end if;
  if document_type <> 'invoice' then
    raise exception 'Only invoices accept payment entries' using errcode = '23514';
  end if;
  if document_status not in ('sent', 'accepted', 'partially_paid', 'overdue') then
    raise exception 'Payments are not allowed for this document status' using errcode = '23514';
  end if;

  select coalesce(sum(p.amount_minor), 0)
    into already_paid
  from public.sales_payments p
  where p.sales_document_id = new.sales_document_id;

  if already_paid + new.amount_minor > document_total then
    raise exception 'Payment would exceed the outstanding document balance' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.update_sales_document_payment_status()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  document_total bigint;
  paid_total numeric;
  current_status text;
  next_status text;
begin
  select d.total_minor, d.status into document_total, current_status
  from public.sales_documents d
  where d.id = new.sales_document_id
    and d.organization_id = new.organization_id
  for update;

  select coalesce(sum(p.amount_minor), 0) into paid_total
  from public.sales_payments p
  where p.sales_document_id = new.sales_document_id;

  if paid_total >= document_total then
    next_status := 'paid';
  else
    next_status := 'partially_paid';
  end if;

  if current_status <> next_status then
    update public.sales_documents
    set status = next_status
    where id = new.sales_document_id and organization_id = new.organization_id;
  end if;
  return new;
end;
$$;

revoke all on function public.validate_sales_payment_insert() from public;
revoke all on function public.update_sales_document_payment_status() from public;

create trigger sales_payments_validate_before_insert
before insert on public.sales_payments
for each row execute function public.validate_sales_payment_insert();
create trigger sales_payments_update_document_status
after insert on public.sales_payments
for each row execute function public.update_sales_document_payment_status();

-- Atomic quote/invoice creation: header, lines, derived totals and audit event commit together.
create or replace function public.create_sales_document_with_lines(
  target_organization_id uuid,
  target_contact_id uuid,
  target_document_number text,
  target_document_type text,
  target_currency varchar,
  target_issue_date date,
  target_due_date date,
  target_notes text,
  target_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  new_document_id uuid;
  line_item jsonb;
  line_position integer := 0;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_member(target_organization_id) then
    raise exception 'Active organization membership required' using errcode = '42501';
  end if;
  if target_lines is null or jsonb_typeof(target_lines) <> 'array'
     or jsonb_array_length(target_lines) < 1 or jsonb_array_length(target_lines) > 100 then
    raise exception 'A document must contain between 1 and 100 lines' using errcode = '22023';
  end if;

  insert into public.sales_documents (
    organization_id, contact_id, document_number, document_type, status,
    issue_date, due_date, currency, notes, created_by
  ) values (
    target_organization_id, target_contact_id, trim(target_document_number),
    target_document_type, 'draft', target_issue_date, target_due_date,
    upper(target_currency), target_notes, actor_id
  ) returning id into new_document_id;

  for line_item in select value from jsonb_array_elements(target_lines)
  loop
    line_position := line_position + 1;
    if jsonb_typeof(line_item) <> 'object' then
      raise exception 'Each document line must be an object' using errcode = '22023';
    end if;
    insert into public.sales_document_lines (
      organization_id, sales_document_id, position, description,
      quantity, unit_price_minor, tax_rate
    ) values (
      target_organization_id,
      new_document_id,
      line_position,
      line_item ->> 'description',
      (line_item ->> 'quantity')::numeric,
      (line_item ->> 'unit_price_minor')::bigint,
      coalesce((line_item ->> 'tax_rate')::numeric, 0)
    );
  end loop;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'sales_document.created',
    'sales_document', new_document_id,
    jsonb_build_object('document_number', trim(target_document_number), 'document_type', target_document_type)
  );
  return new_document_id;
end;
$$;
revoke all on function public.create_sales_document_with_lines(uuid, uuid, text, text, varchar, date, date, text, jsonb) from public;
grant execute on function public.create_sales_document_with_lines(uuid, uuid, text, text, varchar, date, date, text, jsonb) to authenticated;

create or replace function public.audit_business_contact_change()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    case when tg_op = 'INSERT' then 'contact.created' else 'contact.updated' end,
    'business_contact',
    new.id,
    jsonb_build_object('kind', new.kind, 'display_name', new.display_name)
  );
  return new;
end;
$$;

create or replace function public.audit_sales_payment_insert()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    'payment.recorded',
    'sales_payment',
    new.id,
    jsonb_build_object('sales_document_id', new.sales_document_id, 'amount_minor', new.amount_minor, 'currency', new.currency, 'method', new.method)
  );
  return new;
end;
$$;

revoke all on function public.audit_business_contact_change() from public;
revoke all on function public.audit_sales_payment_insert() from public;

create trigger business_contacts_audit_change
after insert or update on public.business_contacts
for each row execute function public.audit_business_contact_change();
create trigger sales_payments_audit_insert
after insert on public.sales_payments
for each row execute function public.audit_sales_payment_insert();

create trigger business_contacts_set_updated_at before update on public.business_contacts
for each row execute function public.set_updated_at();
create trigger sales_documents_set_updated_at before update on public.sales_documents
for each row execute function public.set_updated_at();

alter table public.business_contacts enable row level security;
alter table public.sales_documents enable row level security;
alter table public.sales_document_lines enable row level security;
alter table public.sales_payments enable row level security;

grant select, insert on public.business_contacts to authenticated;
grant update (kind, display_name, email, phone, tax_identifier, address, notes, archived_at) on public.business_contacts to authenticated;
grant select on public.sales_documents to authenticated;
grant update (contact_id, status, issue_date, due_date, notes, archived_at) on public.sales_documents to authenticated;
grant select on public.sales_document_lines to authenticated;
grant select, insert on public.sales_payments to authenticated;

create policy business_contacts_select_members on public.business_contacts
for select to authenticated using (public.is_org_member(organization_id));
create policy business_contacts_insert_members on public.business_contacts
for insert to authenticated with check (public.is_org_member(organization_id) and created_by = auth.uid());
create policy business_contacts_update_managers on public.business_contacts
for update to authenticated using (public.can_manage_org(organization_id))
with check (public.can_manage_org(organization_id));

create policy sales_documents_select_members on public.sales_documents
for select to authenticated using (public.is_org_member(organization_id));
create policy sales_documents_insert_members on public.sales_documents
for insert to authenticated with check (public.is_org_member(organization_id) and created_by = auth.uid() and status = 'draft');
create policy sales_documents_update_managers on public.sales_documents
for update to authenticated using (public.can_manage_org(organization_id))
with check (public.can_manage_org(organization_id));

create policy sales_document_lines_select_members on public.sales_document_lines
for select to authenticated using (public.is_org_member(organization_id));
create policy sales_payments_select_members on public.sales_payments
for select to authenticated using (public.is_org_member(organization_id));
create policy sales_payments_insert_members on public.sales_payments
for insert to authenticated with check (
  public.is_org_member(organization_id)
  and recorded_by = auth.uid()
  and exists (
    select 1 from public.sales_documents d
    where d.id = sales_document_id
      and d.organization_id = sales_payments.organization_id
      and d.document_type = 'invoice'
      and d.status in ('sent', 'accepted', 'partially_paid', 'overdue')
  )
);

-- Payments are append-only for authenticated clients. No client DELETE policies are defined.
-- Archive/void states preserve history; no client DELETE grants are provided.
