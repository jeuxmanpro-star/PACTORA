-- Preserve the expense approval invariant when an unpaid approved expense is voided,
-- and make the outgoing cash ledger append-only at the database boundary.

create or replace function public.guard_expense_status()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  paid_total numeric;
begin
  if new.status is distinct from old.status then
    if not public.can_manage_org(new.organization_id) then
      raise exception 'A manager role is required to change expense status'
        using errcode = '42501';
    end if;

    if not (
      (old.status = 'draft' and new.status in ('approved', 'void'))
      or (old.status = 'approved' and new.status in ('partially_paid', 'paid', 'void'))
      or (old.status = 'partially_paid' and new.status = 'paid')
    ) then
      raise exception 'Invalid expense status transition' using errcode = '23514';
    end if;

    select coalesce(sum(p.amount_minor), 0)
      into paid_total
    from public.expense_payments p
    where p.expense_id = old.id
      and p.organization_id = old.organization_id;

    if new.status = 'approved' and paid_total <> 0 then
      raise exception 'An expense with outgoing payments cannot return to approved'
        using errcode = '23514';
    elsif new.status = 'partially_paid'
      and not (paid_total > 0 and paid_total < new.total_minor) then
      raise exception 'Partially paid status must match a positive, incomplete payment ledger'
        using errcode = '23514';
    elsif new.status = 'paid' and paid_total <> new.total_minor then
      raise exception 'Paid status requires the outgoing-payment ledger to equal the expense total'
        using errcode = '23514';
    elsif new.status = 'void' and paid_total <> 0 then
      raise exception 'An expense with outgoing payments cannot be voided'
        using errcode = '23514';
    end if;

    -- The table constraint requires void expenses to have no approval metadata.
    if new.status = 'void' then
      new.approved_by := null;
      new.approved_at := null;
    end if;
  end if;

  if old.status <> 'draft' and (
    new.supplier_contact_id is distinct from old.supplier_contact_id
    or new.category is distinct from old.category
    or new.description is distinct from old.description
    or new.issue_date is distinct from old.issue_date
    or new.due_date is distinct from old.due_date
    or new.currency is distinct from old.currency
    or new.subtotal_minor is distinct from old.subtotal_minor
    or new.tax_minor is distinct from old.tax_minor
    or new.total_minor is distinct from old.total_minor
  ) then
    raise exception 'Approved expenses are financially immutable' using errcode = '23514';
  end if;

  return new;
end;
$$;

revoke all on function public.guard_expense_status() from public;

create or replace function public.prevent_expense_payment_mutation()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Outgoing payment ledger entries are immutable'
    using errcode = '23514';
end;
$$;

revoke all on function public.prevent_expense_payment_mutation() from public;

create trigger expense_payments_prevent_mutation
before update or delete on public.expense_payments
for each row execute function public.prevent_expense_payment_mutation();
