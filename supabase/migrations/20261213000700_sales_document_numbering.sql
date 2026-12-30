-- Atomic per-organization, per-document-type yearly numbering.
-- The counter row is locked by PostgreSQL's ON CONFLICT update, so concurrent
-- requests cannot receive the same generated number.

create table public.sales_document_sequences (
  organization_id uuid not null references public.organizations(id) on delete restrict,
  document_type text not null,
  document_year integer not null,
  last_issued bigint not null default 0,
  updated_at timestamptz not null default now(),
  constraint sales_document_sequences_pk primary key (organization_id, document_type, document_year),
  constraint sales_document_sequences_type check (
    document_type in ('quote', 'invoice', 'proforma', 'credit_note', 'purchase_order', 'delivery_note')
  ),
  constraint sales_document_sequences_year check (document_year between 1900 and 9999),
  constraint sales_document_sequences_counter check (last_issued >= 0)
);

alter table public.sales_document_sequences enable row level security;
-- No direct client grants or policies: only the SECURITY DEFINER numbering trigger can mutate counters.

create or replace function public.assign_sales_document_number()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  prefix text;
  issued_number bigint;
  issued_year integer;
begin
  if new.document_number is distinct from 'AUTO' then
    return new;
  end if;

  if not public.can_edit_org(new.organization_id) then
    raise exception 'An editable organization role is required to allocate a document number'
      using errcode = '42501';
  end if;

  issued_year := extract(year from new.issue_date)::integer;
  prefix := case new.document_type
    when 'quote' then 'DEV'
    when 'invoice' then 'FAC'
    when 'proforma' then 'PRO'
    when 'credit_note' then 'AVO'
    when 'purchase_order' then 'BC'
    when 'delivery_note' then 'BL'
    else null
  end;

  if prefix is null then
    raise exception 'Unsupported sales document type for numbering' using errcode = '22023';
  end if;

  insert into public.sales_document_sequences (
    organization_id, document_type, document_year, last_issued
  ) values (
    new.organization_id, new.document_type, issued_year, 1
  )
  on conflict (organization_id, document_type, document_year)
  do update set
    last_issued = public.sales_document_sequences.last_issued + 1,
    updated_at = now()
  returning last_issued into issued_number;

  new.document_number := prefix || '-' || issued_year::text || '-' || lpad(issued_number::text, greatest(5, length(issued_number::text)), '0');
  return new;
end;
$$;

revoke all on function public.assign_sales_document_number() from public;

create trigger sales_documents_assign_number
before insert on public.sales_documents
for each row execute function public.assign_sales_document_number();

-- Keep the actual generated number in the audit event, never the internal AUTO sentinel.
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
  final_document_number text;
  line_item jsonb;
  line_position integer := 0;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_edit_org(target_organization_id) then
    raise exception 'An editable organization role is required to create sales documents'
      using errcode = '42501';
  end if;
  if target_lines is null or jsonb_typeof(target_lines) <> 'array'
     or jsonb_array_length(target_lines) < 1 or jsonb_array_length(target_lines) > 100 then
    raise exception 'A document must contain between 1 and 100 lines' using errcode = '22023';
  end if;

  insert into public.sales_documents (
    organization_id, contact_id, document_number, document_type, status,
    issue_date, due_date, currency, notes, created_by
  ) values (
    target_organization_id, target_contact_id, coalesce(nullif(trim(target_document_number), ''), 'AUTO'),
    target_document_type, 'draft', target_issue_date, target_due_date,
    upper(target_currency), target_notes, actor_id
  ) returning id into new_document_id;

  select d.document_number into final_document_number
  from public.sales_documents d
  where d.id = new_document_id;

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
    jsonb_build_object('document_number', final_document_number, 'document_type', target_document_type)
  );
  return new_document_id;
end;
$$;

revoke all on function public.create_sales_document_with_lines(uuid, uuid, text, text, varchar, date, date, text, jsonb) from public;
grant execute on function public.create_sales_document_with_lines(uuid, uuid, text, text, varchar, date, date, text, jsonb) to authenticated;
