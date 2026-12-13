-- Traceable, one-time conversion of an accepted quote into a draft invoice.

alter table public.sales_documents
  add column source_document_id uuid;

alter table public.sales_documents
  add constraint sales_documents_source_document_org_fk
  foreign key (source_document_id, organization_id)
  references public.sales_documents(id, organization_id)
  on delete restrict;

create unique index sales_documents_source_document_once_idx
  on public.sales_documents (source_document_id)
  where source_document_id is not null;

create or replace function public.guard_sales_document_source()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  source_type text;
  source_status text;
begin
  if new.source_document_id is null then
    return new;
  end if;
  if new.document_type <> 'invoice' then
    raise exception 'Only an invoice can reference a source quote' using errcode = '23514';
  end if;

  select d.document_type, d.status
    into source_type, source_status
  from public.sales_documents d
  where d.id = new.source_document_id
    and d.organization_id = new.organization_id
  for update;

  if not found then
    raise exception 'Source document not found in this organization' using errcode = '23503';
  end if;
  if source_type <> 'quote' or source_status <> 'accepted' then
    raise exception 'Only an accepted quote can be converted into an invoice' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_sales_document_source() from public;

create trigger sales_documents_guard_source
before insert or update of source_document_id, document_type
on public.sales_documents
for each row execute function public.guard_sales_document_source();

create or replace function public.guard_converted_quote_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.document_type = 'quote'
     and exists (
       select 1 from public.sales_documents invoice
       where invoice.source_document_id = old.id
         and invoice.organization_id = old.organization_id
     )
     and (
       new.status is distinct from old.status
       or new.contact_id is distinct from old.contact_id
       or new.issue_date is distinct from old.issue_date
       or new.due_date is distinct from old.due_date
       or new.currency is distinct from old.currency
       or new.notes is distinct from old.notes
       or new.archived_at is distinct from old.archived_at
     ) then
    raise exception 'A quote linked to an invoice is immutable'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_converted_quote_status() from public;

create trigger sales_documents_guard_converted_quote_status
before update of status, contact_id, issue_date, due_date, currency, notes, archived_at on public.sales_documents
for each row execute function public.guard_converted_quote_status();

create or replace function public.convert_accepted_quote_to_invoice(
  target_organization_id uuid,
  target_quote_id uuid,
  target_issue_date date default current_date,
  target_due_date date default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  source_quote public.sales_documents%rowtype;
  source_lines jsonb;
  new_invoice_id uuid;
  new_invoice_number text;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_edit_org(target_organization_id) then
    raise exception 'An editable organization role is required to convert a quote'
      using errcode = '42501';
  end if;
  if target_issue_date is null or (target_due_date is not null and target_due_date < target_issue_date) then
    raise exception 'Invalid invoice dates' using errcode = '22023';
  end if;

  select * into source_quote
  from public.sales_documents q
  where q.id = target_quote_id
    and q.organization_id = target_organization_id
  for update;

  if not found then
    raise exception 'Quote not found in this organization' using errcode = 'P0002';
  end if;
  if source_quote.document_type <> 'quote' or source_quote.status <> 'accepted' then
    raise exception 'Only an accepted quote can be converted' using errcode = '23514';
  end if;
  if exists (
    select 1 from public.sales_documents invoice
    where invoice.source_document_id = source_quote.id
      and invoice.organization_id = target_organization_id
  ) then
    raise exception 'This quote has already been converted' using errcode = '23505';
  end if;

  select jsonb_agg(
    jsonb_build_object(
      'description', l.description,
      'quantity', l.quantity,
      'unit_price_minor', l.unit_price_minor,
      'tax_rate', l.tax_rate
    ) order by l.position
  ) into source_lines
  from public.sales_document_lines l
  where l.sales_document_id = source_quote.id
    and l.organization_id = target_organization_id;

  if source_lines is null or jsonb_array_length(source_lines) = 0 then
    raise exception 'The accepted quote has no lines to convert' using errcode = '23514';
  end if;

  new_invoice_id := public.create_sales_document_with_lines(
    target_organization_id,
    source_quote.contact_id,
    'AUTO',
    'invoice',
    source_quote.currency,
    target_issue_date,
    target_due_date,
    source_quote.notes,
    source_lines
  );

  update public.sales_documents
  set source_document_id = source_quote.id
  where id = new_invoice_id
    and organization_id = target_organization_id
  returning document_number into new_invoice_number;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id,
    actor_id,
    'sales_document.converted_from_quote',
    'sales_document',
    new_invoice_id,
    jsonb_build_object(
      'source_quote_id', source_quote.id,
      'source_quote_number', source_quote.document_number,
      'invoice_number', new_invoice_number
    )
  );

  return new_invoice_id;
end;
$$;

revoke all on function public.convert_accepted_quote_to_invoice(uuid, uuid, date, date) from public;
grant execute on function public.convert_accepted_quote_to_invoice(uuid, uuid, date, date) to authenticated;
