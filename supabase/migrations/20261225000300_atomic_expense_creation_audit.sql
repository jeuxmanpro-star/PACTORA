-- Expense creation is audited explicitly in create_expense_with_lines().
-- Remove the insert trigger so the event is emitted exactly once.
drop trigger if exists expenses_audit_created on public.expenses;
drop trigger if exists expenses_audit_change on public.expenses;

-- Guarantee the expense creation audit event within the creation transaction.
-- The explicit insert makes the event atomic with the business operation.
create or replace function public.create_expense_with_lines(
  target_organization_id uuid,
  target_supplier_contact_id uuid,
  target_category text,
  target_description text,
  target_issue_date date,
  target_due_date date,
  target_currency varchar,
  target_notes text,
  target_lines jsonb
)
returns uuid language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  new_expense_id uuid;
  line_item jsonb;
  line_position integer := 0;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_edit_org(target_organization_id) then
    raise exception 'An editable organization role is required' using errcode = '42501';
  end if;
  if target_category not in (
    'rent', 'utilities', 'payroll', 'transport', 'supplies', 'equipment',
    'marketing', 'telecom', 'taxes', 'insurance', 'maintenance', 'professional_services', 'other'
  ) then raise exception 'Unsupported expense category' using errcode = '22023'; end if;
  if target_issue_date is null or (target_due_date is not null and target_due_date < target_issue_date) then
    raise exception 'Invalid expense dates' using errcode = '22023';
  end if;
  if target_currency is null or upper(target_currency) !~ '^[A-Z]{3}$' then
    raise exception 'Invalid expense currency' using errcode = '22023';
  end if;
  if target_lines is null or jsonb_typeof(target_lines) <> 'array'
     or jsonb_array_length(target_lines) < 1 or jsonb_array_length(target_lines) > 100 then
    raise exception 'An expense must contain between 1 and 100 lines' using errcode = '22023';
  end if;

  insert into public.expenses (
    organization_id, supplier_contact_id, expense_number, category, description,
    status, issue_date, due_date, currency, notes, created_by
  ) values (
    target_organization_id, target_supplier_contact_id, 'AUTO', target_category,
    trim(target_description), 'draft', target_issue_date, target_due_date,
    upper(target_currency), target_notes, actor_id
  ) returning id into new_expense_id;

  for line_item in select value from jsonb_array_elements(target_lines)
  loop
    line_position := line_position + 1;
    if jsonb_typeof(line_item) <> 'object' then
      raise exception 'Each expense line must be an object' using errcode = '22023';
    end if;
    insert into public.expense_lines (
      organization_id, expense_id, position, description, quantity, unit_price_minor, tax_rate
    ) values (
      target_organization_id, new_expense_id, line_position,
      line_item ->> 'description', (line_item ->> 'quantity')::numeric,
      (line_item ->> 'unit_price_minor')::bigint,
      coalesce((line_item ->> 'tax_rate')::numeric, 0)
    );
  end loop;

  if not exists (select 1 from public.expense_lines l where l.expense_id = new_expense_id) then
    raise exception 'An expense must contain at least one line' using errcode = '23514';
  end if;

  -- Write the creation event inside the same transaction as the expense.
  -- This is explicit and does not depend on trigger ordering.
  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id,
    actor_id,
    'expense.created',
    'expense',
    new_expense_id,
    jsonb_build_object(
      'category', target_category,
      'total_minor', (select total_minor from public.expenses where id = new_expense_id),
      'currency', upper(target_currency)
    )
  );

  return new_expense_id;
end;
$$;

