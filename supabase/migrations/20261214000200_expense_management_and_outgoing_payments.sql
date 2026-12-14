-- PACTORA expense ledger: supplier obligations, approval and immutable outgoing payments.
-- Expenses are separate from sales invoices: outgoing cash must never mutate receivables.

create table public.expense_sequences (
  organization_id uuid not null references public.organizations(id) on delete restrict,
  expense_year integer not null,
  last_issued bigint not null default 0,
  updated_at timestamptz not null default now(),
  primary key (organization_id, expense_year),
  constraint expense_sequences_year check (expense_year between 1900 and 9999),
  constraint expense_sequences_counter check (last_issued >= 0)
);
alter table public.expense_sequences enable row level security;

create table public.expenses (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  supplier_contact_id uuid,
  expense_number text not null,
  category text not null,
  description text not null,
  status text not null default 'draft',
  issue_date date not null default current_date,
  due_date date,
  currency varchar(3) not null,
  subtotal_minor bigint not null default 0,
  tax_minor bigint not null default 0,
  total_minor bigint not null default 0,
  notes text,
  created_by uuid not null references auth.users(id) on delete restrict,
  approved_by uuid references auth.users(id) on delete restrict,
  approved_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  constraint expenses_supplier_org_fk foreign key (supplier_contact_id, organization_id)
    references public.business_contacts(id, organization_id) on delete restrict,
  constraint expenses_id_org_unique unique (id, organization_id),
  constraint expenses_id_org_currency_unique unique (id, organization_id, currency),
  constraint expenses_number_unique unique (organization_id, expense_number),
  constraint expenses_number_length check (char_length(trim(expense_number)) between 1 and 80),
  constraint expenses_category check (category in (
    'rent', 'utilities', 'payroll', 'transport', 'supplies', 'equipment',
    'marketing', 'telecom', 'taxes', 'insurance', 'maintenance', 'professional_services', 'other'
  )),
  constraint expenses_description check (char_length(trim(description)) between 2 and 240),
  constraint expenses_status check (status in ('draft', 'approved', 'partially_paid', 'paid', 'void')),
  constraint expenses_currency check (currency ~ '^[A-Z]{3}$'),
  constraint expenses_amounts check (
    subtotal_minor >= 0 and tax_minor >= 0 and total_minor = subtotal_minor + tax_minor
  ),
  constraint expenses_positive_total check (total_minor > 0 or status = 'draft'),
  constraint expenses_dates check (due_date is null or due_date >= issue_date),
  constraint expenses_notes check (notes is null or char_length(notes) <= 5000),
  constraint expenses_approval_pair check (
    (status = 'draft' and approved_by is null and approved_at is null)
    or (status = 'void' and approved_by is null and approved_at is null)
    or (status not in ('draft', 'void') and approved_by is not null and approved_at is not null)
  )
);
create index expenses_org_date_idx on public.expenses (organization_id, issue_date desc);
create index expenses_org_status_due_idx on public.expenses (organization_id, status, due_date);
create index expenses_supplier_idx on public.expenses (organization_id, supplier_contact_id);

create table public.expense_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  expense_id uuid not null,
  position integer not null,
  description text not null,
  quantity numeric(14,3) not null,
  unit_price_minor bigint not null,
  tax_rate numeric(6,3) not null default 0,
  line_subtotal_minor bigint not null default 0,
  line_tax_minor bigint not null default 0,
  line_total_minor bigint not null default 0,
  created_at timestamptz not null default now(),
  constraint expense_lines_expense_org_fk foreign key (expense_id, organization_id)
    references public.expenses(id, organization_id) on delete restrict,
  constraint expense_lines_position_unique unique (expense_id, position),
  constraint expense_lines_position_positive check (position > 0),
  constraint expense_lines_description check (char_length(trim(description)) between 1 and 500),
  constraint expense_lines_quantity check (quantity > 0 and quantity <= 1000000),
  constraint expense_lines_price check (
    unit_price_minor between 0 and 9007199254740991
    and line_subtotal_minor >= 0 and line_tax_minor >= 0
    and line_total_minor = line_subtotal_minor + line_tax_minor
  ),
  constraint expense_lines_tax check (tax_rate between 0 and 100)
);
create index expense_lines_parent_idx on public.expense_lines (expense_id, position);

create table public.expense_payments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  expense_id uuid not null,
  amount_minor bigint not null,
  currency varchar(3) not null,
  payment_date date not null default current_date,
  method text not null,
  reference text,
  notes text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint expense_payments_expense_org_currency_fk
    foreign key (expense_id, organization_id, currency)
    references public.expenses(id, organization_id, currency) on delete restrict,
  constraint expense_payments_amount check (amount_minor > 0),
  constraint expense_payments_method check (method in ('cash', 'bank_transfer', 'mobile_money', 'card', 'cheque', 'other')),
  constraint expense_payments_reference check (reference is null or char_length(reference) <= 160),
  constraint expense_payments_notes check (notes is null or char_length(notes) <= 2000)
);
create index expense_payments_expense_idx on public.expense_payments (expense_id, payment_date desc);

create or replace function public.calculate_expense_line()
returns trigger language plpgsql set search_path = pg_catalog, public
as $$
begin
  new.line_subtotal_minor := round(new.quantity * new.unit_price_minor)::bigint;
  new.line_tax_minor := round(new.line_subtotal_minor * new.tax_rate / 100)::bigint;
  new.line_total_minor := new.line_subtotal_minor + new.line_tax_minor;
  return new;
end;
$$;

create or replace function public.refresh_expense_totals(target_expense_id uuid)
returns void language sql security definer set search_path = pg_catalog, public
as $$
  update public.expenses e
  set subtotal_minor = totals.subtotal_minor,
      tax_minor = totals.tax_minor,
      total_minor = totals.subtotal_minor + totals.tax_minor
  from (
    select coalesce(sum(l.line_subtotal_minor), 0)::bigint subtotal_minor,
           coalesce(sum(l.line_tax_minor), 0)::bigint tax_minor
    from public.expense_lines l where l.expense_id = target_expense_id
  ) totals
  where e.id = target_expense_id;
$$;

create or replace function public.sync_expense_totals()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_expense_totals(old.expense_id);
    return old;
  end if;
  if tg_op = 'UPDATE' and old.expense_id <> new.expense_id then
    perform public.refresh_expense_totals(old.expense_id);
  end if;
  perform public.refresh_expense_totals(new.expense_id);
  return new;
end;
$$;

revoke all on function public.calculate_expense_line() from public;
revoke all on function public.refresh_expense_totals(uuid) from public;
revoke all on function public.sync_expense_totals() from public;
create trigger expense_lines_calculate before insert or update on public.expense_lines
for each row execute function public.calculate_expense_line();
create trigger expense_lines_sync_totals after insert or update or delete on public.expense_lines
for each row execute function public.sync_expense_totals();

create or replace function public.assign_expense_number()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  issued_year integer;
  issued_number bigint;
begin
  if new.expense_number <> 'AUTO' then
    raise exception 'Expense numbers are generated by the database' using errcode = '22023';
  end if;
  if not public.can_edit_org(new.organization_id) then
    raise exception 'An editable organization role is required' using errcode = '42501';
  end if;
  issued_year := extract(year from new.issue_date)::integer;
  insert into public.expense_sequences (organization_id, expense_year, last_issued)
  values (new.organization_id, issued_year, 1)
  on conflict (organization_id, expense_year)
  do update set last_issued = public.expense_sequences.last_issued + 1, updated_at = now()
  returning last_issued into issued_number;
  new.expense_number := 'DEP-' || issued_year::text || '-' ||
    lpad(issued_number::text, greatest(5, length(issued_number::text)), '0');
  return new;
end;
$$;
revoke all on function public.assign_expense_number() from public;
create trigger expenses_assign_number before insert on public.expenses
for each row execute function public.assign_expense_number();

create or replace function public.guard_expense_supplier()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
declare supplier_kind text;
begin
  if new.supplier_contact_id is null then return new; end if;
  select c.kind into supplier_kind
  from public.business_contacts c
  where c.id = new.supplier_contact_id and c.organization_id = new.organization_id
    and c.archived_at is null;
  if supplier_kind is null or supplier_kind not in ('supplier', 'both') then
    raise exception 'An active supplier contact in the same organization is required'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_expense_supplier() from public;
create trigger expenses_guard_supplier before insert or update of supplier_contact_id, organization_id
on public.expenses for each row execute function public.guard_expense_supplier();

create or replace function public.audit_expense_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id, auth.uid(),
    case when tg_op = 'INSERT' then 'expense.created' else 'expense.status_changed' end,
    'expense', new.id,
    case when tg_op = 'INSERT'
      then jsonb_build_object('expense_number', new.expense_number, 'category', new.category, 'total_minor', new.total_minor, 'currency', new.currency)
      else jsonb_build_object('from', old.status, 'to', new.status, 'expense_number', new.expense_number)
    end
  );
  return new;
end;
$$;
revoke all on function public.audit_expense_change() from public;
create trigger expenses_audit_change after insert or update of status on public.expenses
for each row execute function public.audit_expense_change();

create or replace function public.audit_expense_payment()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id, auth.uid(), 'expense.payment_recorded', 'expense_payment', new.id,
    jsonb_build_object('expense_id', new.expense_id, 'amount_minor', new.amount_minor,
                       'currency', new.currency, 'method', new.method)
  );
  return new;
end;
$$;
revoke all on function public.audit_expense_payment() from public;
create trigger expense_payments_audit_insert after insert on public.expense_payments
for each row execute function public.audit_expense_payment();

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
  return new_expense_id;
end;
$$;

create or replace function public.approve_expense(target_organization_id uuid, target_expense_id uuid)
returns void language plpgsql security definer set search_path = pg_catalog, public
as $$
declare expense_row public.expenses%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to approve expenses' using errcode = '42501';
  end if;
  select * into expense_row from public.expenses
  where id = target_expense_id and organization_id = target_organization_id
  for update;
  if not found then raise exception 'Expense not found' using errcode = 'P0002'; end if;
  if expense_row.status <> 'draft' then
    raise exception 'Only draft expenses can be approved' using errcode = '23514';
  end if;
  if expense_row.total_minor <= 0 then
    raise exception 'An expense must have a positive total before approval' using errcode = '23514';
  end if;
  update public.expenses
  set status = 'approved', approved_by = auth.uid(), approved_at = now()
  where id = target_expense_id;
end;
$$;

create or replace function public.record_expense_payment(
  target_organization_id uuid,
  target_expense_id uuid,
  target_amount_minor bigint,
  target_payment_date date,
  target_method text,
  target_reference text default null,
  target_notes text default null
)
returns uuid language plpgsql security definer set search_path = pg_catalog, public
as $$
declare
  expense_row public.expenses%rowtype;
  paid_total numeric;
  payment_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to record outgoing payments' using errcode = '42501';
  end if;
  if target_amount_minor is null or target_amount_minor <= 0
     or target_payment_date is null
     or target_method not in ('cash', 'bank_transfer', 'mobile_money', 'card', 'cheque', 'other')
     or (target_reference is not null and char_length(target_reference) > 160)
     or (target_notes is not null and char_length(target_notes) > 2000) then
    raise exception 'Invalid expense payment details' using errcode = '22023';
  end if;

  select * into expense_row from public.expenses
  where id = target_expense_id and organization_id = target_organization_id
  for update;
  if not found then raise exception 'Expense not found' using errcode = 'P0002'; end if;
  if expense_row.status not in ('approved', 'partially_paid') then
    raise exception 'Only approved expenses with an outstanding balance can be paid' using errcode = '23514';
  end if;

  select coalesce(sum(p.amount_minor), 0) into paid_total
  from public.expense_payments p where p.expense_id = target_expense_id;
  if paid_total + target_amount_minor > expense_row.total_minor then
    raise exception 'Payment exceeds the outstanding expense balance' using errcode = '23514';
  end if;

  insert into public.expense_payments (
    organization_id, expense_id, amount_minor, currency, payment_date,
    method, reference, notes, recorded_by
  ) values (
    target_organization_id, target_expense_id, target_amount_minor, expense_row.currency,
    target_payment_date, target_method, target_reference, target_notes, auth.uid()
  ) returning id into payment_id;

  update public.expenses
  set status = case when paid_total + target_amount_minor = expense_row.total_minor
                    then 'paid' else 'partially_paid' end
  where id = target_expense_id;
  return payment_id;
end;
$$;

create or replace function public.guard_expense_status()
returns trigger language plpgsql security definer set search_path = pg_catalog, public
as $$
begin
  if new.status is distinct from old.status then
    if not public.can_manage_org(new.organization_id) then
      raise exception 'A manager role is required to change expense status' using errcode = '42501';
    end if;
    if not (
      (old.status = 'draft' and new.status in ('approved', 'void'))
      or (old.status = 'approved' and new.status in ('partially_paid', 'paid', 'void'))
      or (old.status = 'partially_paid' and new.status = 'paid')
    ) then
      raise exception 'Invalid expense status transition' using errcode = '23514';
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
  if old.status in ('partially_paid', 'paid') and new.status = 'void' then
    raise exception 'An expense with outgoing payments cannot be voided' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_expense_status() from public;
create trigger expenses_guard_status before update on public.expenses
for each row execute function public.guard_expense_status();

revoke all on function public.create_expense_with_lines(uuid, uuid, text, text, date, date, varchar, text, jsonb) from public;
revoke all on function public.approve_expense(uuid, uuid) from public;
revoke all on function public.record_expense_payment(uuid, uuid, bigint, date, text, text, text) from public;
grant execute on function public.create_expense_with_lines(uuid, uuid, text, text, date, date, varchar, text, jsonb) to authenticated;
grant execute on function public.approve_expense(uuid, uuid) to authenticated;
grant execute on function public.record_expense_payment(uuid, uuid, bigint, date, text, text, text) to authenticated;

alter table public.expenses enable row level security;
alter table public.expense_lines enable row level security;
alter table public.expense_payments enable row level security;

grant select on public.expenses, public.expense_lines, public.expense_payments to authenticated;

create policy expenses_select_members on public.expenses
for select to authenticated using (public.is_org_member(organization_id));
create policy expense_lines_select_members on public.expense_lines
for select to authenticated using (public.is_org_member(organization_id));
create policy expense_payments_select_members on public.expense_payments
for select to authenticated using (public.is_org_member(organization_id));

create trigger expenses_set_updated_at before update on public.expenses
for each row execute function public.set_updated_at();
