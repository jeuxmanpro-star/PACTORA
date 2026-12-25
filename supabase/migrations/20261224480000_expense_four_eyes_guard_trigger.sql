-- Attach the independent-approver guard to every expense update.
-- Kept as a follow-up migration so an already-applied approval migration is repaired safely.
drop trigger if exists expenses_guard_four_eyes_status on public.expenses;
create trigger expenses_guard_four_eyes_status
before update on public.expenses
for each row execute function public.guard_expense_status();
