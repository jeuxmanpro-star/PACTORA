-- Every confirmed customer payment produces exactly one immutable receipt.
-- Receipt creation shares the payment transaction: a failed receipt aborts the payment.

create table public.payment_receipt_sequences (
  organization_id uuid not null references public.organizations(id) on delete restrict,
  receipt_year integer not null,
  last_issued bigint not null default 0,
  updated_at timestamptz not null default now(),
  constraint payment_receipt_sequences_pk primary key (organization_id, receipt_year),
  constraint payment_receipt_sequences_year check (receipt_year between 1900 and 9999),
  constraint payment_receipt_sequences_counter check (last_issued >= 0)
);

alter table public.payment_receipt_sequences enable row level security;
-- No direct client grants or policies. The payment trigger alone allocates sequence values.

alter table public.sales_payments
  add constraint sales_payments_receipt_source_unique
  unique (id, organization_id, sales_document_id, currency);

create table public.payment_receipts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  sales_payment_id uuid not null unique,
  sales_document_id uuid not null,
  receipt_number text not null,
  receipt_year integer not null,
  issue_date date not null,
  amount_minor bigint not null,
  currency varchar(3) not null,
  payment_method text not null,
  payment_reference text,
  document_number text not null,
  organization_name text not null,
  payer_name text not null,
  payer_email text,
  payer_phone text,
  payer_address text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  payment_recorded_at timestamptz not null,
  issued_at timestamptz not null default now(),
  constraint payment_receipts_payment_org_document_currency_fk
    foreign key (sales_payment_id, organization_id, sales_document_id, currency)
    references public.sales_payments(id, organization_id, sales_document_id, currency) on delete restrict,
  constraint payment_receipts_document_org_currency_fk
    foreign key (sales_document_id, organization_id, currency)
    references public.sales_documents(id, organization_id, currency) on delete restrict,
  constraint payment_receipts_number_unique unique (organization_id, receipt_number),
  constraint payment_receipts_number_length check (char_length(receipt_number) between 1 and 80),
  constraint payment_receipts_year check (receipt_year between 1900 and 9999 and receipt_year = extract(year from issue_date)::integer),
  constraint payment_receipts_number_format check (receipt_number ~ ('^REC-' || receipt_year::text || '-[0-9]{5,}
  constraint payment_receipts_amount check (amount_minor > 0),
  constraint payment_receipts_currency check (currency ~ '^[A-Z]{3}$'),
  constraint payment_receipts_method check (
    payment_method in ('cash', 'bank_transfer', 'mobile_money', 'card', 'cheque', 'other')
  ),
  constraint payment_receipts_snapshot_names check (
    char_length(trim(organization_name)) between 1 and 180
    and char_length(trim(payer_name)) between 1 and 180
    and char_length(trim(document_number)) between 1 and 80
  ),
  constraint payment_receipts_snapshot_lengths check (
    (payer_email is null or char_length(payer_email) <= 254)
    and (payer_phone is null or char_length(payer_phone) <= 40)
    and (payer_address is null or char_length(payer_address) <= 2000)
  ) 
);

create index payment_receipts_org_date_idx
  on public.payment_receipts (organization_id, issue_date desc, issued_at desc);
create index payment_receipts_document_idx
  on public.payment_receipts (sales_document_id, issue_date desc);
create index payment_receipts_payment_idx
  on public.payment_receipts (sales_payment_id);

create or replace function public.guard_payment_receipt_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Payment receipts are immutable historical records'
    using errcode = '23514';
end;
$$;
revoke all on function public.guard_payment_receipt_immutable() from public;

create trigger payment_receipts_guard_immutable
before update or delete on public.payment_receipts
for each row execute function public.guard_payment_receipt_immutable();

create or replace function public.issue_sales_payment_receipt()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  source_document public.sales_documents%rowtype;
  organization_label text;
  payer_label text;
  payer_email_snapshot text;
  payer_phone_snapshot text;
  payer_address_snapshot text;
  issued_year integer;
  issued_sequence bigint;
  final_receipt_number text;
  receipt_id uuid;
begin
  select d, o.name, c.display_name, c.email, c.phone, c.address
    into source_document, organization_label, payer_label,
         payer_email_snapshot, payer_phone_snapshot, payer_address_snapshot
  from public.sales_documents d
  join public.organizations o on o.id = d.organization_id
  left join public.business_contacts c
    on c.id = d.contact_id and c.organization_id = d.organization_id
  where d.id = new.sales_document_id
    and d.organization_id = new.organization_id
    and d.currency = new.currency;

  if not found or source_document.document_type <> 'invoice' then
    raise exception 'A receipt requires a valid source invoice'
      using errcode = '23514';
  end if;

  issued_year := extract(year from new.payment_date)::integer;

  insert into public.payment_receipt_sequences (
    organization_id, receipt_year, last_issued
  ) values (
    new.organization_id, issued_year, 1
  )
  on conflict (organization_id, receipt_year)
  do update set
    last_issued = public.payment_receipt_sequences.last_issued + 1,
    updated_at = now()
  returning last_issued into issued_sequence;

  final_receipt_number := 'REC-' || issued_year::text || '-' ||
    lpad(issued_sequence::text, greatest(5, length(issued_sequence::text)), '0');

  insert into public.payment_receipts (
    organization_id, sales_payment_id, sales_document_id,
    receipt_number, receipt_year, issue_date, amount_minor, currency,
    payment_method, payment_reference, document_number,
    organization_name, payer_name, payer_email, payer_phone, payer_address,
    recorded_by, payment_recorded_at
  ) values (
    new.organization_id, new.id, new.sales_document_id,
    final_receipt_number, issued_year, new.payment_date, new.amount_minor, new.currency,
    new.method, new.reference, source_document.document_number,
    coalesce(nullif(trim(organization_label), ''), 'PACTORA'),
    coalesce(nullif(trim(payer_label), ''), 'Client non renseigné'),
    payer_email_snapshot, payer_phone_snapshot, payer_address_snapshot,
    new.recorded_by, new.created_at
  ) returning id into receipt_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id, new.recorded_by, 'payment_receipt.issued',
    'payment_receipt', receipt_id,
    jsonb_build_object(
      'receipt_number', final_receipt_number,
      'sales_payment_id', new.id,
      'sales_document_id', new.sales_document_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency
    )
  );

  return new;
end;
$$;
revoke all on function public.issue_sales_payment_receipt() from public;

create trigger sales_payments_create_receipt
after insert on public.sales_payments
for each row execute function public.issue_sales_payment_receipt();

alter table public.payment_receipts enable row level security;
revoke all on public.payment_receipts from anon, authenticated;
grant select on public.payment_receipts to authenticated;

create policy payment_receipts_select_members
on public.payment_receipts
for select to authenticated
using (public.is_org_member(organization_id));

-- No client insert/update/delete grants or policies: receipts are issued only by
-- the AFTER INSERT payment trigger and remain immutable for their entire lifetime.
)),
  constraint payment_receipts_amount check (amount_minor > 0),
  constraint payment_receipts_currency check (currency ~ '^[A-Z]{3}$'),
  constraint payment_receipts_method check (
    payment_method in ('cash', 'bank_transfer', 'mobile_money', 'card', 'cheque', 'other')
  ),
  constraint payment_receipts_snapshot_names check (
    char_length(trim(organization_name)) between 1 and 180
    and char_length(trim(payer_name)) between 1 and 180
    and char_length(trim(document_number)) between 1 and 80
  ),
  constraint payment_receipts_snapshot_lengths check (
    payer_email is null or char_length(payer_email) <= 254
  ) 
);

create index payment_receipts_org_date_idx
  on public.payment_receipts (organization_id, issue_date desc, issued_at desc);
create index payment_receipts_document_idx
  on public.payment_receipts (sales_document_id, issue_date desc);
create index payment_receipts_payment_idx
  on public.payment_receipts (sales_payment_id);

create or replace function public.guard_payment_receipt_immutable()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Payment receipts are immutable historical records'
    using errcode = '23514';
end;
$$;
revoke all on function public.guard_payment_receipt_immutable() from public;

create trigger payment_receipts_guard_immutable
before update or delete on public.payment_receipts
for each row execute function public.guard_payment_receipt_immutable();

create or replace function public.issue_sales_payment_receipt()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  source_document public.sales_documents%rowtype;
  organization_label text;
  payer_label text;
  payer_email_snapshot text;
  payer_phone_snapshot text;
  payer_address_snapshot text;
  issued_year integer;
  issued_sequence bigint;
  final_receipt_number text;
  receipt_id uuid;
begin
  select d, o.name, c.display_name, c.email, c.phone, c.address
    into source_document, organization_label, payer_label,
         payer_email_snapshot, payer_phone_snapshot, payer_address_snapshot
  from public.sales_documents d
  join public.organizations o on o.id = d.organization_id
  left join public.business_contacts c
    on c.id = d.contact_id and c.organization_id = d.organization_id
  where d.id = new.sales_document_id
    and d.organization_id = new.organization_id
    and d.currency = new.currency;

  if not found or source_document.document_type <> 'invoice' then
    raise exception 'A receipt requires a valid source invoice'
      using errcode = '23514';
  end if;

  issued_year := extract(year from new.payment_date)::integer;

  insert into public.payment_receipt_sequences (
    organization_id, receipt_year, last_issued
  ) values (
    new.organization_id, issued_year, 1
  )
  on conflict (organization_id, receipt_year)
  do update set
    last_issued = public.payment_receipt_sequences.last_issued + 1,
    updated_at = now()
  returning last_issued into issued_sequence;

  final_receipt_number := 'REC-' || issued_year::text || '-' ||
    lpad(issued_sequence::text, greatest(5, length(issued_sequence::text)), '0');

  insert into public.payment_receipts (
    organization_id, sales_payment_id, sales_document_id,
    receipt_number, receipt_year, issue_date, amount_minor, currency,
    payment_method, payment_reference, document_number,
    organization_name, payer_name, payer_email, payer_phone, payer_address,
    recorded_by, payment_recorded_at
  ) values (
    new.organization_id, new.id, new.sales_document_id,
    final_receipt_number, issued_year, new.payment_date, new.amount_minor, new.currency,
    new.method, new.reference, source_document.document_number,
    coalesce(nullif(trim(organization_label), ''), 'PACTORA'),
    coalesce(nullif(trim(payer_label), ''), 'Client non renseigné'),
    payer_email_snapshot, payer_phone_snapshot, payer_address_snapshot,
    new.recorded_by, new.created_at
  ) returning id into receipt_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id, new.recorded_by, 'payment_receipt.issued',
    'payment_receipt', receipt_id,
    jsonb_build_object(
      'receipt_number', final_receipt_number,
      'sales_payment_id', new.id,
      'sales_document_id', new.sales_document_id,
      'amount_minor', new.amount_minor,
      'currency', new.currency
    )
  );

  return new;
end;
$$;
revoke all on function public.issue_sales_payment_receipt() from public;

create trigger sales_payments_create_receipt
after insert on public.sales_payments
for each row execute function public.issue_sales_payment_receipt();

alter table public.payment_receipts enable row level security;
revoke all on public.payment_receipts from anon, authenticated;
grant select on public.payment_receipts to authenticated;

create policy payment_receipts_select_members
on public.payment_receipts
for select to authenticated
using (public.is_org_member(organization_id));

-- No client insert/update/delete grants or policies: receipts are issued only by
-- the AFTER INSERT payment trigger and remain immutable for their entire lifetime.
