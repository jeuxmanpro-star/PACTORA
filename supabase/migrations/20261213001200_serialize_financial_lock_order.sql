-- Keep a single lock order for financial operations: invoice first.
-- Refunds already hold the invoice row lock; reading the linked credit note without
-- taking a second row lock avoids an invoice/credit-note deadlock with issuance/voiding.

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
      and c.status = 'sent';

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
