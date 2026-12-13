-- Credit notes and cash refunds are separate, immutable financial ledgers.
-- Credit notes reduce the commercial amount due; refunds record cash leaving the business.

alter table public.sales_documents
  add column credited_invoice_id uuid;

alter table public.sales_documents
  add constraint sales_documents_credited_invoice_org_currency_fk
  foreign key (credited_invoice_id, organization_id, currency)
  references public.sales_documents (id, organization_id, currency)
  on delete restrict;

create index sales_documents_credited_invoice_idx
  on public.sales_documents (credited_invoice_id)
  where credited_invoice_id is not null;

create or replace function public.guard_credit_note_source()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  source_type text;
  source_status text;
begin
  if new.document_type = 'credit_note' then
    if new.credited_invoice_id is null then
      raise exception 'A credit note must reference its source invoice' using errcode = '23514';
    end if;
    if not public.can_manage_org(new.organization_id) then
      raise exception 'A manager role is required to create a credit note' using errcode = '42501';
    end if;

    select d.document_type, d.status
      into source_type, source_status
    from public.sales_documents d
    where d.id = new.credited_invoice_id
      and d.organization_id = new.organization_id
      and d.currency = new.currency
    for update;

    if not found or source_type <> 'invoice' or source_status not in ('sent', 'accepted', 'partially_paid', 'paid', 'overdue') then
      raise exception 'A credit note must reference an issued invoice in the same organization and currency'
        using errcode = '23514';
    end if;
  elsif new.credited_invoice_id is not null then
    raise exception 'Only credit notes can reference a credited invoice' using errcode = '23514';
  end if;

  if tg_op = 'UPDATE'
     and (new.credited_invoice_id is distinct from old.credited_invoice_id
       or new.document_type is distinct from old.document_type
       or new.currency is distinct from old.currency
       or new.organization_id is distinct from old.organization_id) then
    raise exception 'Credit note source and classification are immutable' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_credit_note_source() from public;

create trigger sales_documents_guard_credit_note_source
before insert or update of credited_invoice_id, document_type, currency, organization_id
on public.sales_documents
for each row execute function public.guard_credit_note_source();

create or replace function public.guard_credit_note_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.document_type = 'credit_note' and new.status is distinct from old.status then
    if new.status not in ('sent', 'void') then
      raise exception 'Credit notes can only be issued or voided' using errcode = '23514';
    end if;
    if new.status = 'void' and exists (
      select 1 from public.sales_refunds r where r.credit_note_id = old.id
    ) then
      raise exception 'A credit note with recorded refunds cannot be voided'
        using errcode = '23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_credit_note_status() from public;
create trigger sales_documents_guard_credit_note_status
before update of status on public.sales_documents
for each row execute function public.guard_credit_note_status();

create or replace function public.create_credit_note_from_invoice(
  target_organization_id uuid,
  target_invoice_id uuid,
  target_issue_date date,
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
  source_invoice public.sales_documents%rowtype;
  credit_note_id uuid;
  credit_note_number text;
  line_item jsonb;
  line_position integer := 0;
  reserved_credit numeric;
  requested_credit numeric := 0;
  calculated_subtotal bigint;
  calculated_tax bigint;
  line_subtotal bigint;
  line_tax bigint;
  line_quantity numeric;
  line_price bigint;
  line_rate numeric;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to issue a credit note' using errcode = '42501';
  end if;
  if target_issue_date is null or target_lines is null
     or jsonb_typeof(target_lines) <> 'array'
     or jsonb_array_length(target_lines) < 1 or jsonb_array_length(target_lines) > 100 then
    raise exception 'A credit note needs a date and between 1 and 100 lines' using errcode = '22023';
  end if;

  select * into source_invoice
  from public.sales_documents d
  where d.id = target_invoice_id and d.organization_id = target_organization_id
  for update;

  if not found or source_invoice.document_type <> 'invoice'
     or source_invoice.status not in ('sent', 'accepted', 'partially_paid', 'paid', 'overdue') then
    raise exception 'An issued invoice in this organization is required' using errcode = '23514';
  end if;

  for line_item in select value from jsonb_array_elements(target_lines)
  loop
    if jsonb_typeof(line_item) <> 'object' then
      raise exception 'Each credit note line must be an object' using errcode = '22023';
    end if;
    line_quantity := (line_item ->> 'quantity')::numeric;
    line_price := (line_item ->> 'unit_price_minor')::bigint;
    line_rate := coalesce((line_item ->> 'tax_rate')::numeric, 0);
    if line_quantity <= 0 or line_quantity > 1000000
       or line_price < 0 or line_price > 9007199254740991
       or line_rate < 0 or line_rate > 100 then
      raise exception 'Invalid credit note line values' using errcode = '22023';
    end if;
    line_subtotal := round(line_quantity * line_price)::bigint;
    line_tax := round(line_subtotal * line_rate / 100)::bigint;
    requested_credit := requested_credit + line_subtotal + line_tax;
  end loop;

  select coalesce(sum(c.total_minor), 0)
    into reserved_credit
  from public.sales_documents c
  where c.credited_invoice_id = source_invoice.id
    and c.organization_id = target_organization_id
    and c.status <> 'void';

  if requested_credit <= 0 or reserved_credit + requested_credit > source_invoice.total_minor then
    raise exception 'Credit notes cannot exceed the remaining creditable invoice amount'
      using errcode = '23514';
  end if;

  insert into public.sales_documents (
    organization_id, contact_id, document_number, document_type, status,
    issue_date, currency, notes, created_by, credited_invoice_id
  ) values (
    target_organization_id, source_invoice.contact_id, 'AUTO', 'credit_note', 'draft',
    target_issue_date, source_invoice.currency, target_notes, actor_id, source_invoice.id
  ) returning id, document_number into credit_note_id, credit_note_number;

  for line_item in select value from jsonb_array_elements(target_lines)
  loop
    line_position := line_position + 1;
    insert into public.sales_document_lines (
      organization_id, sales_document_id, position, description,
      quantity, unit_price_minor, tax_rate
    ) values (
      target_organization_id, credit_note_id, line_position,
      line_item ->> 'description',
      (line_item ->> 'quantity')::numeric,
      (line_item ->> 'unit_price_minor')::bigint,
      coalesce((line_item ->> 'tax_rate')::numeric, 0)
    );
  end loop;

  select d.total_minor into requested_credit
  from public.sales_documents d where d.id = credit_note_id;

  if requested_credit <= 0 or requested_credit + reserved_credit > source_invoice.total_minor then
    raise exception 'Calculated credit note total exceeds the remaining invoice amount'
      using errcode = '23514';
  end if;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'credit_note.created',
    'sales_document', credit_note_id,
    jsonb_build_object(
      'credit_note_number', credit_note_number,
      'source_invoice_id', source_invoice.id,
      'source_invoice_number', source_invoice.document_number,
      'amount_minor', requested_credit,
      'currency', source_invoice.currency
    )
  );
  return credit_note_id;
end;
$$;
revoke all on function public.create_credit_note_from_invoice(uuid, uuid, date, text, jsonb) from public;
grant execute on function public.create_credit_note_from_invoice(uuid, uuid, date, text, jsonb) to authenticated;

create table public.sales_refunds (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  sales_document_id uuid not null,
  credit_note_id uuid,
  amount_minor bigint not null,
  currency varchar(3) not null,
  refund_date date not null default current_date,
  method text not null,
  reference text,
  notes text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint sales_refunds_invoice_org_currency_fk
    foreign key (sales_document_id, organization_id, currency)
    references public.sales_documents(id, organization_id, currency) on delete restrict,
  constraint sales_refunds_credit_note_fk
    foreign key (credit_note_id, organization_id, currency)
    references public.sales_documents(id, organization_id, currency) on delete restrict,
  constraint sales_refunds_amount check (amount_minor > 0),
  constraint sales_refunds_currency check (currency ~ '^[A-Z]{3}$'),
  constraint sales_refunds_method check (method in ('cash', 'bank_transfer', 'mobile_money', 'card', 'cheque', 'other')),
  constraint sales_refunds_reference check (reference is null or char_length(reference) <= 160),
  constraint sales_refunds_notes check (notes is null or char_length(notes) <= 2000)
);
create index sales_refunds_invoice_idx on public.sales_refunds (sales_document_id, refund_date desc);
create index sales_refunds_credit_note_idx on public.sales_refunds (credit_note_id) where credit_note_id is not null;

create or replace function public.validate_sales_refund_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invoice_type text;
  invoice_status text;
  cash_received numeric;
  cash_refunded numeric;
  credit_total numeric;
  credit_refunded numeric;
begin
  if not public.can_manage_org(new.organization_id) then
    raise exception 'A manager role is required to record a refund' using errcode = '42501';
  end if;

  select d.document_type, d.status into invoice_type, invoice_status
  from public.sales_documents d
  where d.id = new.sales_document_id
    and d.organization_id = new.organization_id
    and d.currency = new.currency
  for update;

  if not found or invoice_type <> 'invoice' or invoice_status in ('draft', 'void') then
    raise exception 'Refunds must reference an issued invoice in the same organization and currency'
      using errcode = '23514';
  end if;

  select coalesce(sum(p.amount_minor), 0) into cash_received
  from public.sales_payments p where p.sales_document_id = new.sales_document_id;

  select coalesce(sum(r.amount_minor), 0) into cash_refunded
  from public.sales_refunds r where r.sales_document_id = new.sales_document_id;

  if cash_refunded + new.amount_minor > cash_received then
    raise exception 'Cumulative refunds cannot exceed cash payments received'
      using errcode = '23514';
  end if;

  if new.credit_note_id is not null then
    select c.document_type, c.total_minor
      into invoice_type, credit_total
    from public.sales_documents c
    where c.id = new.credit_note_id
      and c.organization_id = new.organization_id
      and c.currency = new.currency
      and c.credited_invoice_id = new.sales_document_id
      and c.status = 'sent'
    for update;

    if not found or invoice_type <> 'credit_note' then
      raise exception 'Refund reference must be an issued credit note for this invoice'
        using errcode = '23514';
    end if;

    select coalesce(sum(r.amount_minor), 0) into credit_refunded
    from public.sales_refunds r where r.credit_note_id = new.credit_note_id;

    if credit_refunded + new.amount_minor > credit_total then
      raise exception 'Refunds linked to a credit note cannot exceed its issued amount'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;
revoke all on function public.validate_sales_refund_insert() from public;
create trigger sales_refunds_validate_before_insert
before insert on public.sales_refunds
for each row execute function public.validate_sales_refund_insert();

create or replace function public.audit_sales_refund_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id, auth.uid(), 'refund.recorded', 'sales_refund', new.id,
    jsonb_build_object(
      'sales_document_id', new.sales_document_id,
      'credit_note_id', new.credit_note_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency,
      'method', new.method
    )
  );
  return new;
end;
$$;
revoke all on function public.audit_sales_refund_insert() from public;
create trigger sales_refunds_audit_insert
after insert on public.sales_refunds
for each row execute function public.audit_sales_refund_insert();

alter table public.sales_refunds enable row level security;
grant select on public.sales_refunds to authenticated;
grant insert on public.sales_refunds to authenticated;

create policy sales_refunds_select_managers on public.sales_refunds
for select to authenticated using (public.can_manage_org(organization_id));
create policy sales_refunds_insert_managers on public.sales_refunds
for insert to authenticated with check (
  public.can_manage_org(organization_id)
  and recorded_by = auth.uid()
);

-- Refunds are append-only. No update/delete grants or policies are created.
