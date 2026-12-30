-- Post a genuine bank-fee expense from an unreconciled statement line.
-- The entire operation is one transaction: expense, approval, bank outflow,
-- reconciliation allocation, audit record and idempotency record either all commit or all roll back.

alter table public.expenses drop constraint expenses_category;
alter table public.expenses add constraint expenses_category check (category in (
  'rent','utilities','payroll','transport','supplies','equipment','marketing',
  'telecom','taxes','insurance','maintenance','professional_services','bank_fees','other'
));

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
    'rent','utilities','payroll','transport','supplies','equipment',
    'marketing','telecom','taxes','insurance','maintenance','professional_services','bank_fees','other'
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
    organization_id,supplier_contact_id,expense_number,category,description,
    status,issue_date,due_date,currency,notes,created_by
  ) values (
    target_organization_id,target_supplier_contact_id,'AUTO',target_category,
    trim(target_description),'draft',target_issue_date,target_due_date,
    upper(target_currency),target_notes,actor_id
  ) returning id into new_expense_id;
  for line_item in select value from jsonb_array_elements(target_lines)
  loop
    line_position := line_position + 1;
    if jsonb_typeof(line_item) <> 'object' then
      raise exception 'Each expense line must be an object' using errcode = '22023';
    end if;
    insert into public.expense_lines (
      organization_id,expense_id,position,description,quantity,unit_price_minor,tax_rate
    ) values (
      target_organization_id,new_expense_id,line_position,
      line_item ->> 'description',(line_item ->> 'quantity')::numeric,
      (line_item ->> 'unit_price_minor')::bigint,
      coalesce((line_item ->> 'tax_rate')::numeric,0)
    );
  end loop;
  if not exists (select 1 from public.expense_lines l where l.expense_id=new_expense_id) then
    raise exception 'An expense must contain at least one line' using errcode = '23514';
  end if;
  return new_expense_id;
end;
$$;
revoke all on function public.create_expense_with_lines(uuid,uuid,text,text,date,date,varchar,text,jsonb) from public;
grant execute on function public.create_expense_with_lines(uuid,uuid,text,text,date,date,varchar,text,jsonb) to authenticated;

create table public.cash_reconciliation_bank_fees (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  reconciliation_id uuid not null,
  line_id uuid not null,
  expense_id uuid not null,
  payment_id uuid not null references public.expense_payments(id) on delete restrict,
  amount_minor bigint not null check (amount_minor > 0),
  currency varchar(3) not null check (currency ~ '^[A-Z]{3}$'),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint cash_reconciliation_bank_fees_one_per_line unique(line_id),
  constraint cash_reconciliation_bank_fees_line_fk
    foreign key(line_id,reconciliation_id,organization_id)
    references public.cash_reconciliation_lines(id,reconciliation_id,organization_id) on delete restrict,
  constraint cash_reconciliation_bank_fees_expense_fk
    foreign key(expense_id,organization_id)
    references public.expenses(id,organization_id) on delete restrict
);
create index cash_reconciliation_bank_fees_session_idx
  on public.cash_reconciliation_bank_fees(organization_id,reconciliation_id,created_at desc);
alter table public.cash_reconciliation_bank_fees enable row level security;
create policy cash_reconciliation_bank_fees_manager_read
  on public.cash_reconciliation_bank_fees for select to authenticated
  using(public.can_manage_org(organization_id));
revoke all on public.cash_reconciliation_bank_fees from public,anon,authenticated;
grant select on public.cash_reconciliation_bank_fees to authenticated;

create or replace function public.record_bank_fee_from_reconciliation_line(
  target_organization_id uuid,
  target_line_id uuid,
  target_description text,
  target_notes text default null
)
returns uuid language plpgsql security definer set search_path=pg_catalog,public
as $$
declare
  actor_id uuid := auth.uid();
  line_row public.cash_reconciliation_lines%rowtype;
  session_row public.cash_reconciliations%rowtype;
  fee_id uuid;
  expense_id uuid;
  payment_id uuid;
  already_recorded public.cash_reconciliation_bank_fees%rowtype;
  allocated_total numeric;
  remaining_amount bigint;
  safe_notes text;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_description is null or char_length(trim(target_description)) not between 3 and 240
     or (target_notes is not null and char_length(trim(target_notes))>2000) then
    raise exception 'Invalid bank fee description or notes' using errcode='22023';
  end if;

  select * into line_row from public.cash_reconciliation_lines
  where id=target_line_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Statement line not found' using errcode='P0002'; end if;
  select * into session_row from public.cash_reconciliations
  where id=line_row.reconciliation_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Reconciliation session not found' using errcode='P0002'; end if;
  if session_row.status<>'open' then raise exception 'Closed reconciliation is immutable' using errcode='55000'; end if;

  select * into already_recorded from public.cash_reconciliation_bank_fees
  where line_id=line_row.id;
  if found then return already_recorded.id; end if;

  if line_row.direction<>'out' then
    raise exception 'Only outgoing statement lines can be recorded as bank fees' using errcode='23514';
  end if;
  if line_row.currency<>session_row.currency
     or line_row.transaction_date not between session_row.period_start and session_row.period_end then
    raise exception 'Statement line currency or date does not match the session' using errcode='23514';
  end if;
  select coalesce(sum(a.amount_minor),0) into allocated_total
  from public.cash_reconciliation_line_allocations a where a.line_id=line_row.id;
  if allocated_total>=line_row.amount_minor then
    raise exception 'This statement line has no remaining amount to classify' using errcode='23514';
  end if;
  if line_row.amount_minor-allocated_total>9007199254740991 then
    raise exception 'Bank fee exceeds the supported safe amount' using errcode='22003';
  end if;
  remaining_amount := (line_row.amount_minor-allocated_total)::bigint;
  safe_notes := concat_ws(E'\n',
    nullif(trim(target_notes),''),
    'Relevé bancaire : '||line_row.description,
    case when line_row.external_reference is not null then 'Référence bancaire : '||line_row.external_reference end,
    'Rapprochement Pactora : '||session_row.id::text
  );

  expense_id := public.create_expense_with_lines(
    target_organization_id,null,'bank_fees',trim(target_description),
    line_row.transaction_date,null,session_row.currency,safe_notes,
    jsonb_build_array(jsonb_build_object(
      'description',trim(target_description),'quantity',1,
      'unit_price_minor',remaining_amount,'tax_rate',0
    ))
  );
  perform public.approve_expense(target_organization_id,expense_id);
  payment_id := public.record_expense_payment_with_account(
    target_organization_id,expense_id,remaining_amount,line_row.transaction_date,
    'bank_transfer',session_row.account_id,line_row.external_reference,
    'Frais bancaires comptabilisés depuis le rapprochement bancaire Pactora.'
  );
  perform public.allocate_cash_reconciliation_movement(
    target_organization_id,line_row.id,'expense_payment',payment_id,remaining_amount
  );
  insert into public.cash_reconciliation_bank_fees(
    organization_id,reconciliation_id,line_id,expense_id,payment_id,
    amount_minor,currency,created_by
  ) values (
    target_organization_id,session_row.id,line_row.id,expense_id,payment_id,
    remaining_amount,session_row.currency,actor_id
  ) returning id into fee_id;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor_id,'treasury.bank_fee_recorded',
    'cash_reconciliation_bank_fee',fee_id,
    jsonb_build_object('line_id',line_row.id,'expense_id',expense_id,
      'payment_id',payment_id,'amount_minor',remaining_amount,'currency',session_row.currency));
  return fee_id;
end;
$$;
revoke all on function public.record_bank_fee_from_reconciliation_line(uuid,uuid,text,text) from public,anon;
grant execute on function public.record_bank_fee_from_reconciliation_line(uuid,uuid,text,text) to authenticated;
