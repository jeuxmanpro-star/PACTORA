-- Supplier credit notes are a non-cash settlement instrument, separate from cash movements.
-- Their allocations reduce supplier payables without rewriting the original expense or payment evidence.

create table public.supplier_credit_notes (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  supplier_contact_id uuid not null,
  source_claim_id uuid,
  credit_note_reference text not null,
  received_on date not null,
  currency varchar(3) not null,
  amount_minor bigint not null check (amount_minor between 1 and 9007199254740991),
  note text,
  recorded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint supplier_credit_note_supplier_fk foreign key(supplier_contact_id,organization_id)
    references public.business_contacts(id,organization_id) on delete restrict,
  constraint supplier_credit_note_claim_fk foreign key(source_claim_id,organization_id)
    references public.purchase_order_supplier_claims(id,organization_id) on delete restrict,
  constraint supplier_credit_note_reference check(char_length(trim(credit_note_reference)) between 1 and 160),
  constraint supplier_credit_note_currency check(currency ~ '^[A-Z]{3}$'),
  constraint supplier_credit_note_note check(note is null or char_length(note)<=2000),
  constraint supplier_credit_note_id_org_currency_unique unique(id,organization_id,currency),
  constraint supplier_credit_note_source_claim_unique unique(source_claim_id),
  constraint supplier_credit_note_supplier_reference_unique unique(organization_id,supplier_contact_id,credit_note_reference)
);
create index supplier_credit_notes_supplier_date_idx
  on public.supplier_credit_notes(organization_id,supplier_contact_id,received_on desc);
alter table public.supplier_credit_notes enable row level security;
create policy supplier_credit_notes_select_members on public.supplier_credit_notes
  for select to authenticated using(public.is_org_member(organization_id));
grant select on public.supplier_credit_notes to authenticated;
revoke insert,update,delete on public.supplier_credit_notes from public,anon,authenticated,service_role;

create table public.supplier_credit_note_allocations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  credit_note_id uuid not null,
  expense_id uuid not null,
  currency varchar(3) not null,
  amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
  allocated_by uuid not null references auth.users(id) on delete restrict,
  allocated_at timestamptz not null default now(),
  constraint supplier_credit_allocation_note_fk foreign key(credit_note_id,organization_id,currency)
    references public.supplier_credit_notes(id,organization_id,currency) on delete restrict,
  constraint supplier_credit_allocation_expense_fk foreign key(expense_id,organization_id,currency)
    references public.expenses(id,organization_id,currency) on delete restrict
);
create index supplier_credit_allocations_note_idx
  on public.supplier_credit_note_allocations(credit_note_id,allocated_at);
create index supplier_credit_allocations_expense_idx
  on public.supplier_credit_note_allocations(expense_id,allocated_at);
alter table public.supplier_credit_note_allocations enable row level security;
create policy supplier_credit_allocations_select_members on public.supplier_credit_note_allocations
  for select to authenticated using(public.is_org_member(organization_id));
grant select on public.supplier_credit_note_allocations to authenticated;
revoke insert,update,delete on public.supplier_credit_note_allocations from public,anon,authenticated,service_role;

create or replace function public.prevent_supplier_credit_ledger_mutation()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  raise exception 'Supplier credit ledger evidence is append-only' using errcode='55000';
end;
$$;
revoke all on function public.prevent_supplier_credit_ledger_mutation() from public;
create trigger supplier_credit_notes_immutable
before update or delete on public.supplier_credit_notes
for each row execute function public.prevent_supplier_credit_ledger_mutation();
create trigger supplier_credit_allocations_immutable
before update or delete on public.supplier_credit_note_allocations
for each row execute function public.prevent_supplier_credit_ledger_mutation();

create or replace function public.record_supplier_credit_note(
  target_organization_id uuid,
  target_supplier_contact_id uuid,
  target_credit_note_reference text,
  target_received_on date,
  target_currency varchar,
  target_amount_minor bigint,
  target_note text default null,
  target_source_claim_id uuid default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare supplier_kind text; claim_row public.purchase_order_supplier_claims%rowtype;
  order_supplier_id uuid; credit_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_supplier_contact_id is null
    or target_credit_note_reference is null
    or char_length(trim(target_credit_note_reference)) not between 1 and 160
    or target_received_on is null
    or target_currency is null or upper(target_currency) !~ '^[A-Z]{3}$'
    or target_amount_minor is null or target_amount_minor not between 1 and 9007199254740991
    or (target_note is not null and char_length(target_note)>2000) then
    raise exception 'Invalid supplier credit note details' using errcode='22023';
  end if;
  select kind into supplier_kind from public.business_contacts
    where id=target_supplier_contact_id and organization_id=target_organization_id
      and archived_at is null for share;
  if supplier_kind is null or supplier_kind not in ('supplier','both') then
    raise exception 'An active supplier contact is required' using errcode='23514';
  end if;
  if target_source_claim_id is not null then
    select * into claim_row from public.purchase_order_supplier_claims
      where id=target_source_claim_id and organization_id=target_organization_id for update;
    if not found or claim_row.status not in ('resolved','closed')
      or claim_row.resolution_code<>'supplier_credit_note_received'
      or claim_row.supplier_credit_note_reference<>trim(target_credit_note_reference)
      or claim_row.supplier_credit_amount_minor<>target_amount_minor
      or claim_row.currency<>upper(target_currency) then
      raise exception 'Supplier credit note does not match the resolved claim evidence' using errcode='23514';
    end if;
    select supplier_contact_id into order_supplier_id from public.purchase_orders
      where id=claim_row.purchase_order_id and organization_id=target_organization_id;
    if order_supplier_id is distinct from target_supplier_contact_id then
      raise exception 'Supplier credit note supplier differs from the claim supplier' using errcode='23514';
    end if;
  end if;
  insert into public.supplier_credit_notes(
    organization_id,supplier_contact_id,source_claim_id,credit_note_reference,
    received_on,currency,amount_minor,note,recorded_by
  ) values(
    target_organization_id,target_supplier_contact_id,target_source_claim_id,
    trim(target_credit_note_reference),target_received_on,upper(target_currency),
    target_amount_minor,nullif(trim(target_note),''),auth.uid()
  ) returning id into credit_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'finance.supplier_credit_note_recorded',
    'supplier_credit_note',credit_id,jsonb_build_object(
      'supplier_contact_id',target_supplier_contact_id,'reference',trim(target_credit_note_reference),
      'currency',upper(target_currency),'amount_minor',target_amount_minor,
      'source_claim_id',target_source_claim_id));
  return credit_id;
end;
$$;
revoke all on function public.record_supplier_credit_note(uuid,uuid,text,date,varchar,bigint,text,uuid) from public,anon;
grant execute on function public.record_supplier_credit_note(uuid,uuid,text,date,varchar,bigint,text,uuid) to authenticated;

create or replace function public.apply_supplier_credit_note(
  target_organization_id uuid,
  target_credit_note_id uuid,
  target_expense_id uuid,
  target_amount_minor bigint
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare credit_row public.supplier_credit_notes%rowtype; expense_row public.expenses%rowtype;
  credit_used numeric; cash_paid numeric; credit_applied numeric; allocation_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_amount_minor is null or target_amount_minor not between 1 and 9007199254740991 then
    raise exception 'A positive credit allocation is required' using errcode='22023';
  end if;
  select * into credit_row from public.supplier_credit_notes
    where id=target_credit_note_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Supplier credit note not found' using errcode='P0002'; end if;
  select * into expense_row from public.expenses
    where id=target_expense_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Supplier expense not found' using errcode='P0002'; end if;
  if expense_row.status not in ('approved','partially_paid')
    or expense_row.supplier_contact_id is distinct from credit_row.supplier_contact_id
    or expense_row.currency<>credit_row.currency then
    raise exception 'Credit note and approved supplier expense must share supplier and currency' using errcode='23514';
  end if;
  select coalesce(sum(a.amount_minor),0) into credit_used
    from public.supplier_credit_note_allocations a where a.credit_note_id=credit_row.id;
  if credit_used+target_amount_minor>credit_row.amount_minor then
    raise exception 'Credit allocation exceeds the available supplier credit note balance' using errcode='23514';
  end if;
  select coalesce(sum(p.amount_minor),0) into cash_paid
    from public.expense_payments p where p.expense_id=expense_row.id;
  select coalesce(sum(a.amount_minor),0) into credit_applied
    from public.supplier_credit_note_allocations a where a.expense_id=expense_row.id;
  if cash_paid+credit_applied+target_amount_minor>expense_row.total_minor then
    raise exception 'Credit allocation exceeds the outstanding supplier payable' using errcode='23514';
  end if;
  insert into public.supplier_credit_note_allocations(
    organization_id,credit_note_id,expense_id,currency,amount_minor,allocated_by
  ) values(
    target_organization_id,credit_row.id,expense_row.id,credit_row.currency,target_amount_minor,auth.uid()
  ) returning id into allocation_id;
  update public.expenses set status=case
    when cash_paid+credit_applied+target_amount_minor=expense_row.total_minor then 'paid'
    else 'partially_paid' end
  where id=expense_row.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'finance.supplier_credit_applied',
    'supplier_credit_note_allocation',allocation_id,jsonb_build_object(
      'credit_note_id',credit_row.id,'expense_id',expense_row.id,
      'amount_minor',target_amount_minor,'currency',credit_row.currency));
  return allocation_id;
end;
$$;
revoke all on function public.apply_supplier_credit_note(uuid,uuid,uuid,bigint) from public,anon;
grant execute on function public.apply_supplier_credit_note(uuid,uuid,uuid,bigint) to authenticated;

-- Recalculate the payable from both immutable settlement instruments: outgoing cash and
-- supplier credit allocations. Credits never create cash movements.
create or replace function public.guard_expense_status()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare settled_total numeric;
begin
  if new.status is distinct from old.status then
    if not public.can_manage_org(new.organization_id) then
      raise exception 'A manager role is required to change expense status' using errcode='42501';
    end if;
    if not (
      (old.status='draft' and new.status in ('approved','void'))
      or (old.status='approved' and new.status in ('partially_paid','paid','void'))
      or (old.status='partially_paid' and new.status='paid')
    ) then
      raise exception 'Invalid expense status transition' using errcode='23514';
    end if;
    select coalesce(sum(p.amount_minor),0) into settled_total
      from public.expense_payments p where p.expense_id=old.id and p.organization_id=old.organization_id;
    select settled_total+coalesce(sum(a.amount_minor),0) into settled_total
      from public.supplier_credit_note_allocations a where a.expense_id=old.id and a.organization_id=old.organization_id;
    if new.status='approved' and settled_total<>0 then
      raise exception 'A settled expense cannot return to approved' using errcode='23514';
    elsif new.status='partially_paid' and not(settled_total>0 and settled_total<new.total_minor) then
      raise exception 'Partially settled status must match an incomplete settlement ledger' using errcode='23514';
    elsif new.status='paid' and settled_total<>new.total_minor then
      raise exception 'Paid status requires cash and supplier credits to equal the expense total' using errcode='23514';
    elsif new.status='void' and settled_total<>0 then
      raise exception 'An expense with settlements cannot be voided' using errcode='23514';
    end if;
    if new.status='void' then new.approved_by:=null; new.approved_at:=null; end if;
  end if;
  if old.status<>'draft' and (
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
    raise exception 'Approved expenses are financially immutable' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_expense_status() from public;

-- Keep the cash ledger append-only and reject any payment that would over-settle after credits.
create or replace function public.guard_expense_payment_total()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare expense_row public.expenses%rowtype; cash_total numeric; credit_total numeric;
begin
  select * into expense_row from public.expenses
    where id=new.expense_id and organization_id=new.organization_id for update;
  if not found then raise exception 'Expense not found' using errcode='23503'; end if;
  select coalesce(sum(amount_minor),0) into cash_total from public.expense_payments
    where expense_id=new.expense_id and organization_id=new.organization_id;
  select coalesce(sum(amount_minor),0) into credit_total from public.supplier_credit_note_allocations
    where expense_id=new.expense_id and organization_id=new.organization_id;
  if cash_total+credit_total+new.amount_minor>expense_row.total_minor then
    raise exception 'Cash payment exceeds the outstanding payable after supplier credits' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_expense_payment_total() from public;
create trigger expense_payments_supplier_credit_balance_guard
before insert on public.expense_payments
for each row execute function public.guard_expense_payment_total();

-- Account-aware cash payments must derive their next status from cash plus credits, not cash alone.
create or replace function public.record_expense_payment_with_account(
  target_organization_id uuid,target_expense_id uuid,target_amount_minor bigint,
  target_payment_date date,target_method text,target_account_id uuid,
  target_reference text default null,target_notes text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare expense_row public.expenses%rowtype; settled_total numeric; payment_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to record outgoing payments' using errcode='42501';
  end if;
  if target_amount_minor is null or target_amount_minor<=0 or target_amount_minor>9007199254740991
    or target_payment_date is null
    or target_method not in ('cash','bank_transfer','mobile_money','card','cheque','other')
    or target_account_id is null
    or (target_reference is not null and char_length(target_reference)>160)
    or (target_notes is not null and char_length(target_notes)>2000) then
    raise exception 'Invalid expense payment details or missing cash account' using errcode='22023';
  end if;
  select * into expense_row from public.expenses
    where id=target_expense_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Expense not found' using errcode='P0002'; end if;
  if expense_row.status not in ('approved','partially_paid') then
    raise exception 'Only approved expenses with an outstanding balance can be paid' using errcode='23514';
  end if;
  select coalesce(sum(p.amount_minor),0) into settled_total
    from public.expense_payments p where p.expense_id=target_expense_id;
  select settled_total+coalesce(sum(a.amount_minor),0) into settled_total
    from public.supplier_credit_note_allocations a where a.expense_id=target_expense_id;
  if settled_total+target_amount_minor>expense_row.total_minor then
    raise exception 'Payment exceeds the outstanding expense balance after supplier credits' using errcode='23514';
  end if;
  insert into public.expense_payments(
    organization_id,expense_id,amount_minor,currency,payment_date,method,reference,notes,recorded_by,account_id
  ) values(
    target_organization_id,target_expense_id,target_amount_minor,expense_row.currency,
    target_payment_date,target_method,target_reference,target_notes,auth.uid(),target_account_id
  ) returning id into payment_id;
  update public.expenses set status=case
    when settled_total+target_amount_minor=expense_row.total_minor then 'paid'
    else 'partially_paid' end where id=target_expense_id;
  return payment_id;
end;
$$;
revoke all on function public.record_expense_payment_with_account(uuid,uuid,bigint,date,text,uuid,text,text) from public,anon;
grant execute on function public.record_expense_payment_with_account(uuid,uuid,bigint,date,text,uuid,text,text) to authenticated;

-- Legacy non-account RPC remains supported but uses the same net payable invariant.
create or replace function public.record_expense_payment(
  target_organization_id uuid,target_expense_id uuid,target_amount_minor bigint,
  target_payment_date date,target_method text,target_reference text default null,target_notes text default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare expense_row public.expenses%rowtype; settled_total numeric; payment_id uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to record outgoing payments' using errcode='42501';
  end if;
  if target_amount_minor is null or target_amount_minor<=0 or target_amount_minor>9007199254740991
    or target_payment_date is null
    or target_method not in ('cash','bank_transfer','mobile_money','card','cheque','other')
    or (target_reference is not null and char_length(target_reference)>160)
    or (target_notes is not null and char_length(target_notes)>2000) then
    raise exception 'Invalid expense payment details' using errcode='22023';
  end if;
  select * into expense_row from public.expenses
    where id=target_expense_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Expense not found' using errcode='P0002'; end if;
  if expense_row.status not in ('approved','partially_paid') then
    raise exception 'Only approved expenses with an outstanding balance can be paid' using errcode='23514';
  end if;
  select coalesce(sum(p.amount_minor),0) into settled_total
    from public.expense_payments p where p.expense_id=target_expense_id;
  select settled_total+coalesce(sum(a.amount_minor),0) into settled_total
    from public.supplier_credit_note_allocations a where a.expense_id=target_expense_id;
  if settled_total+target_amount_minor>expense_row.total_minor then
    raise exception 'Payment exceeds the outstanding expense balance after supplier credits' using errcode='23514';
  end if;
  insert into public.expense_payments(
    organization_id,expense_id,amount_minor,currency,payment_date,method,reference,notes,recorded_by
  ) values(
    target_organization_id,target_expense_id,target_amount_minor,expense_row.currency,
    target_payment_date,target_method,target_reference,target_notes,auth.uid()
  ) returning id into payment_id;
  update public.expenses set status=case
    when settled_total+target_amount_minor=expense_row.total_minor then 'paid'
    else 'partially_paid' end where id=target_expense_id;
  return payment_id;
end;
$$;
revoke all on function public.record_expense_payment(uuid,uuid,bigint,date,text,text,text) from public,anon;
grant execute on function public.record_expense_payment(uuid,uuid,bigint,date,text,text,text) to authenticated;

-- Claim resolution posts a supplier credit note through a database trigger, so the
-- ledger entry is atomic even if another approved internal path updates the claim.
create or replace function public.post_supplier_credit_note_from_claim()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare order_supplier_id uuid; credit_id uuid;
begin
  if old.status is distinct from 'resolved'
    and new.status='resolved'
    and new.resolution_code='supplier_credit_note_received' then
    if new.supplier_credit_note_reference is null or new.supplier_credit_amount_minor is null
      or new.supplier_credit_amount_minor<=0 then
      raise exception 'Resolved supplier credit claim requires complete credit note evidence' using errcode='23514';
    end if;
    select supplier_contact_id into order_supplier_id from public.purchase_orders
      where id=new.purchase_order_id and organization_id=new.organization_id;
    if order_supplier_id is null then
      raise exception 'Supplier credit claim has no valid purchase order supplier' using errcode='23514';
    end if;
    insert into public.supplier_credit_notes(
      organization_id,supplier_contact_id,source_claim_id,credit_note_reference,
      received_on,currency,amount_minor,note,recorded_by
    ) values(
      new.organization_id,order_supplier_id,new.id,trim(new.supplier_credit_note_reference),
      current_date,new.currency,new.supplier_credit_amount_minor,new.resolution_note,coalesce(auth.uid(),new.resolved_by)
    ) returning id into credit_id;
    insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
    values(new.organization_id,coalesce(auth.uid(),new.resolved_by),'finance.supplier_credit_note_recorded',
      'supplier_credit_note',credit_id,jsonb_build_object(
        'supplier_contact_id',order_supplier_id,'reference',trim(new.supplier_credit_note_reference),
        'currency',new.currency,'amount_minor',new.supplier_credit_amount_minor,'source_claim_id',new.id));
  end if;
  return new;
end;
$$;
revoke all on function public.post_supplier_credit_note_from_claim() from public,anon;
drop trigger if exists purchase_order_supplier_claim_credit_note_posting on public.purchase_order_supplier_claims;
create trigger purchase_order_supplier_claim_credit_note_posting
after update of status,resolution_code on public.purchase_order_supplier_claims
for each row execute function public.post_supplier_credit_note_from_claim();

create or replace function public.review_purchase_order_supplier_claim(
  target_organization_id uuid,target_claim_id uuid,target_action text,target_note text default null,
  target_resolution_code text default null,target_credit_note_reference text default null,
  target_credit_amount_minor bigint default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare claim_row public.purchase_order_supplier_claims%rowtype; order_supplier_id uuid; credit_id uuid;
  clean_note text:=nullif(trim(target_note),''); next_status text;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_action is null or target_action not in ('start_review','request_follow_up','resolve','close')
    or (clean_note is not null and char_length(clean_note)>3000)
    or (target_action in ('request_follow_up','resolve') and char_length(coalesce(clean_note,''))<5)
    or (target_action='resolve' and (target_resolution_code is null or target_resolution_code not in (
      'replacement_received','supplier_credit_note_received','refund_received',
      'price_correction_confirmed','explanation_accepted','claim_rejected','no_action'
    )))
    or (target_action<>'resolve' and (target_resolution_code is not null or target_credit_note_reference is not null or target_credit_amount_minor is not null))
    or (target_credit_note_reference is not null and char_length(trim(target_credit_note_reference)) not between 1 and 160)
    or (target_credit_amount_minor is not null and target_credit_amount_minor not between 1 and 9007199254740991) then
    raise exception 'Invalid supplier claim review' using errcode='22023';
  end if;
  select * into claim_row from public.purchase_order_supplier_claims
    where id=target_claim_id and organization_id=target_organization_id for update;
  if not found or claim_row.status='closed' then
    raise exception 'Supplier claim is not available for review' using errcode='23514';
  end if;
  if target_action='close' and claim_row.status<>'resolved' then
    raise exception 'Only a resolved claim can be closed' using errcode='23514';
  end if;
  if target_action='resolve' and claim_row.status='resolved' then
    raise exception 'Supplier claim is already resolved' using errcode='23514';
  end if;
  if target_action='start_review' then next_status:='under_review';
  elsif target_action='request_follow_up' then next_status:='awaiting_supplier';
  elsif target_action='resolve' then next_status:='resolved';
  else next_status:='closed';
  end if;
  if target_action='resolve' and target_resolution_code='supplier_credit_note_received'
    and (target_credit_note_reference is null or target_credit_amount_minor is null) then
    raise exception 'A received supplier credit note requires its reference and amount' using errcode='22023';
  end if;
  if target_action='resolve' and target_resolution_code<>'supplier_credit_note_received'
    and (target_credit_note_reference is not null or target_credit_amount_minor is not null) then
    raise exception 'Credit note evidence must match a supplier credit note resolution' using errcode='22023';
  end if;
  update public.purchase_order_supplier_claims set
    status=next_status,updated_at=now(),
    resolution_code=case when target_action='resolve' then target_resolution_code else resolution_code end,
    resolution_note=case when target_action='resolve' then clean_note else resolution_note end,
    supplier_credit_note_reference=case when target_action='resolve' then nullif(trim(target_credit_note_reference),'') else supplier_credit_note_reference end,
    supplier_credit_amount_minor=case when target_action='resolve' then target_credit_amount_minor else supplier_credit_amount_minor end,
    resolved_by=case when target_action='resolve' then auth.uid() else resolved_by end,
    resolved_at=case when target_action='resolve' then now() else resolved_at end
  where id=claim_row.id;
  if target_action='resolve' and target_resolution_code='supplier_credit_note_received' then
    select supplier_contact_id into order_supplier_id from public.purchase_orders
      where id=claim_row.purchase_order_id and organization_id=target_organization_id;
    insert into public.supplier_credit_notes(
      organization_id,supplier_contact_id,source_claim_id,credit_note_reference,
      received_on,currency,amount_minor,note,recorded_by
    ) values(
      target_organization_id,order_supplier_id,claim_row.id,trim(target_credit_note_reference),
      current_date,claim_row.currency,target_credit_amount_minor,clean_note,auth.uid()
    ) on conflict (source_claim_id) do nothing returning id into credit_id;
    if credit_id is not null then
      insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
      values(target_organization_id,auth.uid(),'finance.supplier_credit_note_recorded',
        'supplier_credit_note',credit_id,jsonb_build_object(
          'supplier_contact_id',order_supplier_id,'reference',trim(target_credit_note_reference),
          'currency',claim_row.currency,'amount_minor',target_credit_amount_minor,'source_claim_id',claim_row.id));
    end if;
  end if;
  insert into public.purchase_order_supplier_claim_events(
    organization_id,claim_id,event_type,from_status,to_status,actor_kind,actor_user_id,note,metadata
  ) values(target_organization_id,claim_row.id,
    case target_action when 'start_review' then 'review_started' when 'request_follow_up' then 'supplier_follow_up_requested'
      when 'resolve' then 'claim_resolved' else 'claim_closed' end,
    claim_row.status,next_status,'organization',auth.uid(),clean_note,
    jsonb_build_object('resolution_code',target_resolution_code,
      'credit_note_reference_present',target_credit_note_reference is not null,
      'credit_amount_recorded',target_credit_amount_minor is not null,
      'supplier_credit_note_created',target_action='resolve' and target_resolution_code='supplier_credit_note_received'));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.supplier_claim_reviewed',
    'purchase_order_supplier_claim',claim_row.id,jsonb_build_object('action',target_action,'status',next_status));
  return claim_row.id;
end;
$$;
revoke all on function public.review_purchase_order_supplier_claim(uuid,uuid,text,text,text,text,bigint) from public,anon;
grant execute on function public.review_purchase_order_supplier_claim(uuid,uuid,text,text,text,text,bigint) to authenticated;

-- A claim-sourced credit note must have been created by the resolution transaction above.
revoke all on function public.record_supplier_credit_note(uuid,uuid,text,date,varchar,bigint,text,uuid) from public,anon;
