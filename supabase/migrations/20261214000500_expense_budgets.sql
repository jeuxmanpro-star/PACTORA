-- PACTORA expense budgets: approved commitments and paid cash are reported separately.
-- Budget periods are currency-specific. A budget is immutable after activation.

create table public.expense_budgets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  period_start date not null,
  period_end date not null,
  currency varchar(3) not null,
  status text not null default 'draft',
  created_by uuid not null references auth.users(id) on delete restrict,
  activated_by uuid references auth.users(id) on delete restrict,
  activated_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint expense_budgets_name check (char_length(trim(name)) between 2 and 120),
  constraint expense_budgets_period check (period_end >= period_start),
  constraint expense_budgets_currency check (currency ~ '^[A-Z]{3}$'),
  constraint expense_budgets_status check (status in ('draft', 'active')),
  constraint expense_budgets_activation_pair check (
    (status = 'draft' and activated_by is null and activated_at is null)
    or (status = 'active' and activated_by is not null and activated_at is not null)
  ),
  constraint expense_budgets_period_unique unique
    (organization_id, currency, period_start, period_end),
  constraint expense_budgets_id_org_unique unique (id, organization_id)
);
create index expense_budgets_org_period_idx
  on public.expense_budgets (organization_id, period_start desc, period_end);

create table public.expense_budget_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  budget_id uuid not null,
  category text not null,
  amount_minor bigint not null,
  created_at timestamptz not null default now(),
  constraint expense_budget_lines_budget_org_fk
    foreign key (budget_id, organization_id)
    references public.expense_budgets(id, organization_id) on delete restrict,
  constraint expense_budget_lines_category check (category in (
    'rent', 'utilities', 'payroll', 'transport', 'supplies', 'equipment',
    'marketing', 'telecom', 'taxes', 'insurance', 'maintenance',
    'professional_services', 'other'
  )),
  constraint expense_budget_lines_amount check (amount_minor > 0),
  constraint expense_budget_lines_category_unique unique (budget_id, category)
);
create index expense_budget_lines_org_category_idx
  on public.expense_budget_lines (organization_id, category);

create or replace function public.guard_expense_budget_header()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'UPDATE' then
    if old.status <> 'draft' and (
      new.organization_id is distinct from old.organization_id
      or new.name is distinct from old.name
      or new.period_start is distinct from old.period_start
      or new.period_end is distinct from old.period_end
      or new.currency is distinct from old.currency
      or new.created_by is distinct from old.created_by
    ) then
      raise exception 'An active budget identity and period are immutable'
        using errcode = '23514';
    end if;
    if old.status = 'active' and (
      new.activated_by is distinct from old.activated_by
      or new.activated_at is distinct from old.activated_at
    ) then
      raise exception 'Budget activation metadata is immutable'
        using errcode = '23514';
    end if;
    if new.status is distinct from old.status then
      if old.status <> 'draft' or new.status <> 'active'
         or not public.can_manage_org(old.organization_id) then
        raise exception 'Only a manager can activate a draft budget'
          using errcode = '42501';
      end if;
      if new.activated_by is distinct from auth.uid() or new.activated_at is null then
        raise exception 'Budget activation metadata must identify the current actor'
          using errcode = '23514';
      end if;
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_expense_budget_header() from public;
create trigger expense_budgets_guard_header
before update on public.expense_budgets
for each row execute function public.guard_expense_budget_header();

create or replace function public.guard_expense_budget_line()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  parent_budget public.expense_budgets%rowtype;
  parent_id uuid;
begin
  -- Moving a line must be allowed only when both the source and destination
  -- budgets are drafts; otherwise an active allocation could be removed.
  if tg_op = 'UPDATE' and old.budget_id is distinct from new.budget_id then
    select * into parent_budget
    from public.expense_budgets
    where id = old.budget_id
    for update;
    if not found or parent_budget.status <> 'draft' then
      raise exception 'Lines cannot be removed from an active budget'
        using errcode = '23514';
    end if;
  end if;

  parent_id := case when tg_op = 'DELETE' then old.budget_id else new.budget_id end;
  select * into parent_budget
  from public.expense_budgets
  where id = parent_id
  for update;
  if not found or parent_budget.status <> 'draft' then
    raise exception 'Only draft budgets can have their lines changed'
      using errcode = '23514';
  end if;
  if tg_op <> 'DELETE' and new.organization_id <> parent_budget.organization_id then
    raise exception 'Budget line organization mismatch' using errcode = '23514';
  end if;
  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$$;
revoke all on function public.guard_expense_budget_line() from public;
create trigger expense_budget_lines_guard
before insert or update or delete on public.expense_budget_lines
for each row execute function public.guard_expense_budget_line();

create or replace function public.save_expense_budget(
  target_organization_id uuid,
  target_budget_id uuid,
  target_name text,
  target_period_start date,
  target_period_end date,
  target_currency varchar,
  target_lines jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  saved_budget_id uuid;
  line_item jsonb;
  line_category text;
  line_amount bigint;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to manage budgets' using errcode = '42501';
  end if;
  if target_name is null or char_length(trim(target_name)) not between 2 and 120
     or target_period_start is null or target_period_end is null
     or target_period_end < target_period_start
     or target_currency is null or upper(target_currency) !~ '^[A-Z]{3}$'
     or target_lines is null or jsonb_typeof(target_lines) <> 'array'
     or jsonb_array_length(target_lines) < 1 or jsonb_array_length(target_lines) > 13 then
    raise exception 'Invalid budget details or line count' using errcode = '22023';
  end if;

  if target_budget_id is null then
    insert into public.expense_budgets (
      organization_id, name, period_start, period_end, currency, created_by
    ) values (
      target_organization_id, trim(target_name), target_period_start,
      target_period_end, upper(target_currency), actor_id
    ) returning id into saved_budget_id;
  else
    select id into saved_budget_id
    from public.expense_budgets
    where id = target_budget_id
      and organization_id = target_organization_id
      and status = 'draft'
    for update;
    if not found then
      raise exception 'Draft budget not found' using errcode = 'P0002';
    end if;
    update public.expense_budgets
    set name = trim(target_name),
        period_start = target_period_start,
        period_end = target_period_end,
        currency = upper(target_currency)
    where id = saved_budget_id;
    delete from public.expense_budget_lines where budget_id = saved_budget_id;
  end if;

  for line_item in select value from jsonb_array_elements(target_lines)
  loop
    if jsonb_typeof(line_item) <> 'object'
       or coalesce(line_item ->> 'category', '') not in (
         'rent', 'utilities', 'payroll', 'transport', 'supplies', 'equipment',
         'marketing', 'telecom', 'taxes', 'insurance', 'maintenance',
         'professional_services', 'other'
       )
       or coalesce(line_item ->> 'amount_minor', '') !~ '^[1-9][0-9]{0,15}$' then
      raise exception 'Invalid budget category or amount' using errcode = '22023';
    end if;
    line_category := line_item ->> 'category';
    line_amount := (line_item ->> 'amount_minor')::bigint;
    insert into public.expense_budget_lines (
      organization_id, budget_id, category, amount_minor
    ) values (
      target_organization_id, saved_budget_id, line_category, line_amount
    );
  end loop;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'expense_budget.saved',
    'expense_budget', saved_budget_id,
    jsonb_build_object(
      'period_start', target_period_start,
      'period_end', target_period_end,
      'currency', upper(target_currency),
      'line_count', jsonb_array_length(target_lines)
    )
  );
  return saved_budget_id;
end;
$$;

create or replace function public.activate_expense_budget(
  target_organization_id uuid,
  target_budget_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  budget_row public.expense_budgets%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to activate budgets' using errcode = '42501';
  end if;
  -- Serialize activations for this organization so concurrent requests cannot
  -- both pass the overlapping-period check.
  perform 1 from public.organizations
  where id = target_organization_id
  for update;
  select * into budget_row
  from public.expense_budgets
  where id = target_budget_id and organization_id = target_organization_id
  for update;
  if not found or budget_row.status <> 'draft' then
    raise exception 'Only a draft budget can be activated' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.expense_budget_lines
    where budget_id = target_budget_id
  ) then
    raise exception 'A budget needs at least one category allocation' using errcode = '23514';
  end if;
  if exists (
    select 1
    from public.expense_budgets other
    where other.organization_id = target_organization_id
      and other.currency = budget_row.currency
      and other.status = 'active'
      and other.id <> target_budget_id
      and other.period_start <= budget_row.period_end
      and other.period_end >= budget_row.period_start
  ) then
    raise exception 'An active budget already covers part of this period and currency'
      using errcode = '23514';
  end if;
  update public.expense_budgets
  set status = 'active', activated_by = auth.uid(), activated_at = now()
  where id = target_budget_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, auth.uid(), 'expense_budget.activated',
    'expense_budget', target_budget_id,
    jsonb_build_object('period_start', budget_row.period_start,
                       'period_end', budget_row.period_end,
                       'currency', budget_row.currency)
  );
end;
$$;

revoke all on function public.save_expense_budget(uuid, uuid, text, date, date, varchar, jsonb) from public;
revoke all on function public.activate_expense_budget(uuid, uuid) from public;
grant execute on function public.save_expense_budget(uuid, uuid, text, date, date, varchar, jsonb) to authenticated;
grant execute on function public.activate_expense_budget(uuid, uuid) to authenticated;

alter table public.expense_budgets enable row level security;
alter table public.expense_budget_lines enable row level security;
grant select on public.expense_budgets, public.expense_budget_lines to authenticated;

create policy expense_budgets_select_members on public.expense_budgets
for select to authenticated using (public.is_org_member(organization_id));
create policy expense_budget_lines_select_members on public.expense_budget_lines
for select to authenticated using (public.is_org_member(organization_id));

-- Committed expense is measured by the expense issue date; paid cash is measured
-- by the payment date. These are intentionally separate to prevent double counting.
create or replace view public.expense_budget_performance
with (security_invoker = true)
as
select
  b.id as budget_id,
  b.organization_id,
  b.name as budget_name,
  b.period_start,
  b.period_end,
  b.currency,
  b.status as budget_status,
  l.category,
  l.amount_minor as budgeted_minor,
  coalesce(committed.total_minor, 0)::bigint as committed_minor,
  coalesce(paid.total_minor, 0)::bigint as paid_cash_minor,
  (l.amount_minor - coalesce(committed.total_minor, 0))::bigint as remaining_minor
from public.expense_budgets b
join public.expense_budget_lines l on l.budget_id = b.id
left join lateral (
  select sum(e.total_minor)::bigint as total_minor
  from public.expenses e
  where e.organization_id = b.organization_id
    and e.currency = b.currency
    and e.category = l.category
    and e.issue_date between b.period_start and b.period_end
    and e.status in ('approved', 'partially_paid', 'paid')
) committed on true
left join lateral (
  select sum(p.amount_minor)::bigint as total_minor
  from public.expense_payments p
  join public.expenses e on e.id = p.expense_id
  where e.organization_id = b.organization_id
    and e.currency = b.currency
    and e.category = l.category
    and p.payment_date between b.period_start and b.period_end
) paid on true;

grant select on public.expense_budget_performance to authenticated;

create trigger expense_budgets_set_updated_at
before update on public.expense_budgets
for each row execute function public.set_updated_at();
