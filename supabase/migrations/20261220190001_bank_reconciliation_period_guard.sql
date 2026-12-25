-- Prevent overlapping open bank reconciliations for the same account.
-- Without this guard, one ledger movement could be allocated across two competing sessions.
create or replace function public.guard_cash_reconciliation_period_overlap()
returns trigger
language plpgsql
security definer
set search_path=pg_catalog,public
as $$
begin
  if exists (
    select 1
    from public.cash_reconciliations existing
    where existing.organization_id=new.organization_id
      and existing.account_id=new.account_id
      and existing.id is distinct from new.id
      and daterange(existing.period_start,existing.period_end,'[]')
        && daterange(new.period_start,new.period_end,'[]')
  ) then
    raise exception 'A reconciliation session already covers part of this account period'
      using errcode='23P01';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_cash_reconciliation_period_overlap() from public,anon,authenticated;
create trigger cash_reconciliation_period_overlap_guard
before insert or update of organization_id,account_id,period_start,period_end
on public.cash_reconciliations
for each row execute function public.guard_cash_reconciliation_period_overlap();
