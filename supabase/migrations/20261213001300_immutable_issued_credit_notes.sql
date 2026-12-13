-- Issued credit notes are immutable financial instruments: do not void them.
-- Draft credit notes may be voided to release their reserved credit capacity.

create or replace function public.guard_credit_note_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  source_status text;
begin
  if old.document_type = 'credit_note' and new.status is distinct from old.status then
    if not public.can_manage_org(old.organization_id) then
      raise exception 'A manager role is required to change credit note status'
        using errcode = '42501';
    end if;

    if new.status not in ('sent', 'void') then
      raise exception 'Credit notes can only be issued or voided' using errcode = '23514';
    end if;

    if old.status = 'sent' and new.status = 'void' then
      raise exception 'An issued credit note cannot be voided; preserve it and create a correcting document'
        using errcode = '23514';
    end if;

    if new.status = 'sent' then
      select d.status into source_status
      from public.sales_documents d
      where d.id = old.credited_invoice_id
        and d.organization_id = old.organization_id
        and d.currency = old.currency
        and d.document_type = 'invoice'
      for update;

      if not found or source_status not in ('sent', 'accepted', 'partially_paid', 'paid', 'overdue') then
        raise exception 'The source invoice is no longer eligible for credit note issuance'
          using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end;
$$;

revoke all on function public.guard_credit_note_status() from public;
