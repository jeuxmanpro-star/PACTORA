-- Keep expense creation and status-change audit events explicit and independently attached.
-- This avoids silently losing creation events when a later migration replaces status guards.

create or replace function public.audit_expense_created()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    new.organization_id,
    auth.uid(),
    'expense.created',
    'expense',
    new.id,
    jsonb_build_object(
      'expense_number', new.expense_number,
      'category', new.category,
      'total_minor', new.total_minor,
      'currency', new.currency
    )
  );
  return new;
end;
$$;

revoke all on function public.audit_expense_created() from public, anon, authenticated;

drop trigger if exists expenses_audit_change on public.expenses;
drop trigger if exists expenses_audit_created on public.expenses;
drop trigger if exists expenses_audit_status_change on public.expenses;

create trigger expenses_audit_created
after insert on public.expenses
for each row execute function public.audit_expense_created();

create trigger expenses_audit_status_change
after update of status on public.expenses
for each row execute function public.audit_expense_change();

