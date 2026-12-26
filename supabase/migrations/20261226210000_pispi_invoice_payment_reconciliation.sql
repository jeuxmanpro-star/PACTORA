-- Bind each PI-SPI collection request to one real PACTORA invoice.
-- A verified IRREVOCABLE transfer becomes one immutable sales_payment, receipt and accounting posting.

create table public.pispi_invoice_payment_requests (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  transaction_id text not null,
  sales_document_id uuid not null,
  requested_amount_minor bigint not null,
  currency varchar(3) not null default 'XOF',
  payer_alias text not null,
  payee_alias text not null,
  provider_status text not null default 'INITIE',
  end_to_end_id text,
  sales_payment_id uuid unique,
  status text not null default 'registered',
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pispi_invoice_payment_request_tx_unique unique (organization_id, transaction_id),
  constraint pispi_invoice_payment_request_e2e_unique unique (organization_id, end_to_end_id),
  constraint pispi_invoice_payment_request_invoice_fk
    foreign key (sales_document_id, organization_id, currency)
    references public.sales_documents(id, organization_id, currency) on delete restrict,
  constraint pispi_invoice_payment_request_payment_fk
    foreign key (sales_payment_id) references public.sales_payments(id) on delete restrict,
  constraint pispi_invoice_payment_request_amount check (requested_amount_minor > 0),
  constraint pispi_invoice_payment_request_currency check (currency = 'XOF'),
  constraint pispi_invoice_payment_request_status check (status in ('registered', 'created', 'settled', 'rejected', 'cancelled')),
  constraint pispi_invoice_payment_request_provider_status check (provider_status in ('INITIE', 'ENVOYE', 'IRREVOCABLE', 'REJETE', 'ANNULE'))
);

create index pispi_invoice_payment_requests_invoice_idx
  on public.pispi_invoice_payment_requests (organization_id, sales_document_id, created_at desc);

alter table public.pispi_invoice_payment_requests enable row level security;
revoke all on public.pispi_invoice_payment_requests from anon, authenticated;
grant select on public.pispi_invoice_payment_requests to authenticated;
create policy pispi_invoice_payment_requests_member_read
  on public.pispi_invoice_payment_requests for select to authenticated
  using (public.is_org_member(organization_id));

create or replace function public.register_pispi_invoice_payment_request(
  target_organization_id uuid,
  target_transaction_id text,
  target_document_number text,
  target_amount_minor bigint,
  target_payer_alias text,
  target_payee_alias text
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  invoice_row public.sales_documents%rowtype;
  issued_credits numeric;
  paid_total numeric;
  refunded_total numeric;
  reserved_total numeric;
  outstanding numeric;
  request_id uuid;
begin
  if actor_id is null or not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to register a PI-SPI invoice request' using errcode = '42501';
  end if;
  if extensions.digest(
    convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
    'sha256'
  ) <> decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex') then
    raise exception 'Trusted server context required' using errcode = '42501';
  end if;
  if target_transaction_id !~ '^[A-Za-z0-9._:-]{1,64}$'
     or target_document_number is null or char_length(trim(target_document_number)) not between 1 and 80
     or target_amount_minor is null or target_amount_minor <= 0
     or target_payer_alias !~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
     or target_payee_alias !~* '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
    raise exception 'Invalid PI-SPI invoice payment request data' using errcode = '22023';
  end if;

  select * into invoice_row
  from public.sales_documents d
  where d.organization_id = target_organization_id
    and d.document_number = trim(target_document_number)
    and d.document_type = 'invoice'
    and d.currency = 'XOF'
  for update;

  if not found or invoice_row.status not in ('sent', 'accepted', 'partially_paid', 'overdue') then
    raise exception 'An issued XOF invoice in this organization is required' using errcode = '23514';
  end if;

  select coalesce(sum(c.total_minor), 0) into issued_credits
  from public.sales_documents c
  where c.credited_invoice_id = invoice_row.id
    and c.organization_id = target_organization_id
    and c.status = 'sent';
  select coalesce(sum(p.amount_minor), 0) into paid_total
  from public.sales_payments p where p.sales_document_id = invoice_row.id;
  select coalesce(sum(r.amount_minor), 0) into refunded_total
  from public.sales_refunds r where r.sales_document_id = invoice_row.id;
  select coalesce(sum(q.requested_amount_minor), 0) into reserved_total
  from public.pispi_invoice_payment_requests q
  where q.organization_id = target_organization_id
    and q.sales_document_id = invoice_row.id
    and q.status in ('registered', 'created');

  outstanding := greatest(invoice_row.total_minor - issued_credits - (paid_total - refunded_total) - reserved_total, 0);
  if target_amount_minor > outstanding then
    raise exception 'PI-SPI request exceeds the unreserved outstanding invoice balance' using errcode = '23514';
  end if;

  insert into public.pispi_invoice_payment_requests (
    organization_id, transaction_id, sales_document_id, requested_amount_minor,
    currency, payer_alias, payee_alias, created_by
  ) values (
    target_organization_id, target_transaction_id, invoice_row.id, target_amount_minor,
    'XOF', target_payer_alias, target_payee_alias, actor_id
  ) returning id into request_id;
  return request_id;
end;
$$;
revoke all on function public.register_pispi_invoice_payment_request(uuid,text,text,bigint,text,text) from public, anon, authenticated;
grant execute on function public.register_pispi_invoice_payment_request(uuid,text,text,bigint,text,text) to authenticated;

create or replace function public.update_pispi_invoice_payment_request(
  target_organization_id uuid,
  target_transaction_id text,
  target_provider_status text,
  target_end_to_end_id text default null
) returns void
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  next_status text;
  request_row public.pispi_invoice_payment_requests%rowtype;
begin
  if actor_id is null or not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to update a PI-SPI invoice request' using errcode = '42501';
  end if;
  if extensions.digest(
    convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
    'sha256'
  ) <> decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex') then
    raise exception 'Trusted server context required' using errcode = '42501';
  end if;
  if target_provider_status is null or target_provider_status not in ('INITIE', 'ENVOYE', 'IRREVOCABLE', 'REJETE', 'ANNULE')
     or (target_end_to_end_id is not null and target_end_to_end_id !~ '^[A-Za-z0-9._:-]{8,128}$') then
    raise exception 'Invalid PI-SPI provider status or end-to-end identifier' using errcode = '22023';
  end if;
  next_status := case
    when target_provider_status = 'REJETE' then 'rejected'
    when target_provider_status = 'ANNULE' then 'cancelled'
    when target_provider_status in ('ENVOYE', 'IRREVOCABLE') then 'created'
    else 'registered'
  end;
  select * into request_row
  from public.pispi_invoice_payment_requests q
  where q.organization_id = target_organization_id
    and q.transaction_id = target_transaction_id
  for update;
  if not found then raise exception 'PI-SPI invoice request link not found' using errcode = 'P0002'; end if;
  if request_row.status = 'settled'
     or (request_row.status in ('rejected', 'cancelled') and request_row.status <> next_status)
     or (request_row.end_to_end_id is not null and target_end_to_end_id is not null
       and request_row.end_to_end_id <> target_end_to_end_id) then
    raise exception 'A terminal PI-SPI invoice request cannot be changed' using errcode = '23514';
  end if;
  update public.pispi_invoice_payment_requests
  set provider_status = target_provider_status,
      end_to_end_id = coalesce(target_end_to_end_id, end_to_end_id),
      status = next_status,
      updated_at = now()
  where id = request_row.id;
end;
$$;
revoke all on function public.update_pispi_invoice_payment_request(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.update_pispi_invoice_payment_request(uuid,text,text,text) to authenticated;

create or replace function public.record_pispi_invoice_payment(
  target_organization_id uuid,
  target_transaction_id text,
  target_end_to_end_id text,
  target_verified_status text
) returns uuid
language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  request_row public.pispi_invoice_payment_requests%rowtype;
  payment_id uuid;
begin
  if actor_id is null or not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to record a PI-SPI payment' using errcode = '42501';
  end if;
  if extensions.digest(
    convert_to(coalesce((coalesce(current_setting('request.headers', true), '{}')::jsonb)->>'x-pactora-server-proof', ''), 'UTF8'),
    'sha256'
  ) <> decode('f41b896990ae53b38e1f86995638f6b1d5cfe6a7e85df2a7dc2c11f5adcca65b', 'hex') then
    raise exception 'Trusted server context required' using errcode = '42501';
  end if;
  if target_verified_status is distinct from 'IRREVOCABLE' then
    raise exception 'Only an irrevocable PI-SPI payment can be posted' using errcode = '23514';
  end if;
  if target_end_to_end_id is null or target_end_to_end_id !~ '^[A-Za-z0-9._:-]{8,128}
  select * into request_row
  from public.pispi_invoice_payment_requests q
  where q.organization_id = target_organization_id
    and q.transaction_id = target_transaction_id;
  if not found then raise exception 'PI-SPI invoice request link not found' using errcode = 'P0002'; end if;
  if request_row.sales_payment_id is not null then return request_row.sales_payment_id; end if;

  perform 1 from public.sales_documents d
  where d.id = request_row.sales_document_id
    and d.organization_id = target_organization_id
  for update;
  if not found then raise exception 'Linked invoice not found' using errcode = 'P0002'; end if;

  select * into request_row
  from public.pispi_invoice_payment_requests q
  where q.organization_id = target_organization_id
    and q.transaction_id = target_transaction_id
  for update;
  if request_row.sales_payment_id is not null then return request_row.sales_payment_id; end if;
  if request_row.status <> 'created'
     or request_row.end_to_end_id is distinct from target_end_to_end_id then
    raise exception 'PI-SPI payment does not match the registered invoice request' using errcode = '23514';
  end if;

  insert into public.sales_payments (
    organization_id, sales_document_id, amount_minor, currency, payment_date,
    method, reference, notes, recorded_by
  ) values (
    target_organization_id, request_row.sales_document_id, request_row.requested_amount_minor,
    request_row.currency, current_date, 'bank_transfer',
    'PI-SPI:' || request_row.end_to_end_id,
    'Paiement irrévocable vérifié auprès de PI-SPI', actor_id
  ) returning id into payment_id;

  update public.pispi_invoice_payment_requests
  set status = 'settled', provider_status = 'IRREVOCABLE',
      sales_payment_id = payment_id, updated_at = now()
  where id = request_row.id;
  return payment_id;
end;
$$;
revoke all on function public.record_pispi_invoice_payment(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.record_pispi_invoice_payment(uuid,text,text,text) to authenticated;
 then
    raise exception 'A valid PI-SPI end-to-end identifier is required' using errcode = '22023';
  end if;

  -- Keep the global financial lock order: invoice row first, then request link.
  select * into request_row
  from public.pispi_invoice_payment_requests q
  where q.organization_id = target_organization_id
    and q.transaction_id = target_transaction_id;
  if not found then raise exception 'PI-SPI invoice request link not found' using errcode = 'P0002'; end if;
  if request_row.sales_payment_id is not null then return request_row.sales_payment_id; end if;

  perform 1 from public.sales_documents d
  where d.id = request_row.sales_document_id
    and d.organization_id = target_organization_id
  for update;
  if not found then raise exception 'Linked invoice not found' using errcode = 'P0002'; end if;

  select * into request_row
  from public.pispi_invoice_payment_requests q
  where q.organization_id = target_organization_id
    and q.transaction_id = target_transaction_id
  for update;
  if request_row.sales_payment_id is not null then return request_row.sales_payment_id; end if;
  if request_row.status <> 'created'
     or request_row.end_to_end_id is distinct from target_end_to_end_id then
    raise exception 'PI-SPI payment does not match the registered invoice request' using errcode = '23514';
  end if;

  insert into public.sales_payments (
    organization_id, sales_document_id, amount_minor, currency, payment_date,
    method, reference, notes, recorded_by
  ) values (
    target_organization_id, request_row.sales_document_id, request_row.requested_amount_minor,
    request_row.currency, current_date, 'bank_transfer',
    'PI-SPI:' || request_row.end_to_end_id,
    'Paiement irrévocable vérifié auprès de PI-SPI', actor_id
  ) returning id into payment_id;

  update public.pispi_invoice_payment_requests
  set status = 'settled', provider_status = 'IRREVOCABLE',
      sales_payment_id = payment_id, updated_at = now()
  where id = request_row.id;
  return payment_id;
end;
$$;
revoke all on function public.record_pispi_invoice_payment(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.record_pispi_invoice_payment(uuid,text,text,text) to authenticated;
