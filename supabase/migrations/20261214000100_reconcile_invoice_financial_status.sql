-- Reconcile invoice workflow status from the net commercial receivable and cash ledger.
-- Payments, refunds and issued credit notes all affect the same derived balance.

create or replace function public.sync_invoice_financial_status(target_invoice_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invoice_row public.sales_documents%rowtype;
  issued_credits numeric;
  paid_total numeric;
  refunded_total numeric;
  net_receivable numeric;
  net_cash_received numeric;
  derived_status text;
begin
  select * into invoice_row
  from public.sales_documents
  where id = target_invoice_id and document_type = 'invoice'
  for update;

  if not found or invoice_row.status in ('draft', 'void', 'rejected') then
    return;
  end if;

  select coalesce(sum(c.total_minor), 0)
    into issued_credits
  from public.sales_documents c
  where c.credited_invoice_id = invoice_row.id
    and c.organization_id = invoice_row.organization_id
    and c.status = 'sent';

  select coalesce(sum(p.amount_minor), 0)
    into paid_total
  from public.sales_payments p
  where p.sales_document_id = invoice_row.id;

  select coalesce(sum(r.amount_minor), 0)
    into refunded_total
  from public.sales_refunds r
  where r.sales_document_id = invoice_row.id;

  net_receivable := greatest(invoice_row.total_minor - issued_credits, 0);
  net_cash_received := paid_total - refunded_total;

  if net_cash_received >= net_receivable then
    derived_status := 'paid';
  elsif net_cash_received > 0 then
    derived_status := 'partially_paid';
  elsif invoice_row.due_date is not null and invoice_row.due_date < current_date then
    derived_status := 'overdue';
  elsif invoice_row.status = 'accepted' then
    derived_status := 'accepted';
  else
    derived_status := 'sent';
  end if;

  if invoice_row.status is distinct from derived_status then
    update public.sales_documents
    set status = derived_status
    where id = invoice_row.id
      and organization_id = invoice_row.organization_id;
  end if;
end;
$$;

revoke all on function public.sync_invoice_financial_status(uuid) from public;

-- Keep manual workflow transitions guarded, but allow financial status to reopen
-- when an immutable refund changes the net cash position.
create or replace function public.validate_sales_document_status_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  has_lines boolean;
  issued_credits numeric;
  paid_total numeric;
  refunded_total numeric;
  net_receivable numeric;
  net_cash_received numeric;
begin
  if new.status = old.status then
    return new;
  end if;

  if not (
    (old.status = 'draft' and new.status in ('sent', 'void'))
    or (old.status = 'sent' and new.status in ('accepted', 'rejected', 'partially_paid', 'paid', 'void', 'overdue'))
    or (old.status = 'accepted' and new.status in ('partially_paid', 'paid', 'void', 'overdue'))
    or (old.status = 'partially_paid' and new.status in ('paid', 'void', 'overdue'))
    or (old.status = 'overdue' and new.status in ('partially_paid', 'paid', 'void'))
    or (old.status = 'rejected' and new.status = 'void')
    -- Only nested, database-triggered reconciliation may reopen a settled invoice.
    or (
      pg_trigger_depth() > 1
      and new.document_type = 'invoice'
      and old.status in ('paid', 'partially_paid', 'overdue')
      and new.status in ('sent', 'accepted', 'partially_paid', 'paid', 'overdue')
    )
  ) then
    raise exception 'Invalid sales document status transition' using errcode = '23514';
  end if;

  if new.status = 'sent' then
    select exists(
      select 1 from public.sales_document_lines l
      where l.sales_document_id = new.id
    ) into has_lines;

    if not has_lines then
      raise exception 'A document needs at least one line before sending' using errcode = '23514';
    end if;
  end if;

  if new.status in ('partially_paid', 'paid', 'overdue') and new.document_type <> 'invoice' then
    raise exception 'Only invoices can enter payment-related statuses' using errcode = '23514';
  end if;

  if new.document_type = 'invoice'
     and new.status in ('partially_paid', 'paid', 'overdue') then
    select coalesce(sum(c.total_minor), 0)
      into issued_credits
    from public.sales_documents c
    where c.credited_invoice_id = new.id
      and c.organization_id = new.organization_id
      and c.status = 'sent';

    select coalesce(sum(p.amount_minor), 0)
      into paid_total
    from public.sales_payments p
    where p.sales_document_id = new.id;

    select coalesce(sum(r.amount_minor), 0)
      into refunded_total
    from public.sales_refunds r
    where r.sales_document_id = new.id;

    net_receivable := greatest(new.total_minor - issued_credits, 0);
    net_cash_received := paid_total - refunded_total;

    if new.status = 'partially_paid'
       and not (net_cash_received > 0 and net_cash_received < net_receivable) then
      raise exception 'Partial payment status must match the net cash and receivable balances'
        using errcode = '23514';
    end if;

    if new.status = 'paid' and not (net_cash_received >= net_receivable) then
      raise exception 'An invoice is settled only when net cash covers the net receivable'
        using errcode = '23514';
    end if;

    if new.status = 'overdue'
       and not (coalesce(new.due_date < current_date, false)
         and net_cash_received < net_receivable) then
      raise exception 'Only an outstanding invoice past its due date can be overdue'
        using errcode = '23514';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.validate_sales_document_status_transition() from public;

-- Reuse the same reconciliation after payment posting, rather than comparing
-- cash receipts to the gross invoice total.
create or replace function public.update_sales_document_payment_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.sync_invoice_financial_status(new.sales_document_id);
  return new;
end;
$$;

revoke all on function public.update_sales_document_payment_status() from public;

create or replace function public.sync_invoice_after_refund_insert()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  perform public.sync_invoice_financial_status(new.sales_document_id);
  return new;
end;
$$;

revoke all on function public.sync_invoice_after_refund_insert() from public;

create trigger sales_refunds_sync_invoice_status
after insert on public.sales_refunds
for each row execute function public.sync_invoice_after_refund_insert();

create or replace function public.sync_invoice_after_credit_note_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.document_type = 'credit_note'
     and new.status is distinct from old.status then
    perform public.sync_invoice_financial_status(new.credited_invoice_id);
  end if;
  return new;
end;
$$;

revoke all on function public.sync_invoice_after_credit_note_status() from public;

create trigger sales_documents_sync_invoice_after_credit_note
after update of status on public.sales_documents
for each row
when (old.document_type = 'credit_note' and new.status is distinct from old.status)
execute function public.sync_invoice_after_credit_note_status();
