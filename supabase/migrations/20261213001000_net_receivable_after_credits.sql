-- Payment availability is based on the net receivable after issued credits and cash refunds.
-- Locking the invoice row serializes payments, refunds and credit-note creation.

create or replace function public.validate_sales_payment_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  document_total bigint;
  document_status text;
  document_type text;
  issued_credits numeric;
  already_paid numeric;
  already_refunded numeric;
  net_receivable numeric;
  net_cash_received numeric;
begin
  select d.total_minor, d.status, d.document_type
    into document_total, document_status, document_type
  from public.sales_documents d
  where d.id = new.sales_document_id
    and d.organization_id = new.organization_id
    and d.currency = new.currency
  for update;

  if not found then
    raise exception 'Sales document not found' using errcode = '23503';
  end if;
  if document_type <> 'invoice' then
    raise exception 'Only invoices accept payment entries' using errcode = '23514';
  end if;
  if document_status not in ('sent', 'accepted', 'partially_paid', 'paid', 'overdue') then
    raise exception 'Payments are not allowed for this document status' using errcode = '23514';
  end if;

  select coalesce(sum(c.total_minor), 0)
    into issued_credits
  from public.sales_documents c
  where c.credited_invoice_id = new.sales_document_id
    and c.organization_id = new.organization_id
    and c.status = 'sent';

  select coalesce(sum(p.amount_minor), 0)
    into already_paid
  from public.sales_payments p
  where p.sales_document_id = new.sales_document_id;

  select coalesce(sum(r.amount_minor), 0)
    into already_refunded
  from public.sales_refunds r
  where r.sales_document_id = new.sales_document_id;

  net_receivable := greatest(document_total - issued_credits, 0);
  net_cash_received := already_paid - already_refunded;

  if new.amount_minor > net_receivable - net_cash_received then
    raise exception 'Payment would exceed the net outstanding invoice balance after credits and refunds'
      using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke all on function public.validate_sales_payment_insert() from public;
