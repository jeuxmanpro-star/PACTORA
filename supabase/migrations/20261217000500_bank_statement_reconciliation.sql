-- Bank statement reconciliation: imported statement evidence is separate from the cash ledger.
create table public.cash_reconciliations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  account_id uuid not null,
  period_start date not null,
  period_end date not null,
  statement_opening_balance_minor bigint not null,
  statement_closing_balance_minor bigint not null,
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  status text not null default 'open' check (status in ('open','closed')),
  matched_count integer not null default 0 check (matched_count >= 0),
  unmatched_count integer not null default 0 check (unmatched_count >= 0),
  ledger_closing_balance_minor numeric,
  difference_minor numeric,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  closed_by uuid references auth.users(id),
  closed_at timestamptz,
  constraint cash_reconciliations_period_check check (period_start <= period_end),
  constraint cash_reconciliations_closed_shape check (
    (status = 'open' and closed_by is null and closed_at is null and ledger_closing_balance_minor is null and difference_minor is null)
    or
    (status = 'closed' and closed_by is not null and closed_at is not null and ledger_closing_balance_minor is not null and difference_minor = 0)
  ),
  constraint cash_reconciliations_org_id_unique unique (organization_id, id),
  constraint cash_reconciliations_account_org_currency_fk
    foreign key (account_id, organization_id, currency)
    references public.cash_accounts(id, organization_id, currency)
);
create index cash_reconciliations_account_period_idx
  on public.cash_reconciliations(organization_id, account_id, period_end desc);

create table public.cash_reconciliation_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  reconciliation_id uuid not null references public.cash_reconciliations(id) on delete cascade,
  transaction_date date not null,
  description text not null check (length(trim(description)) between 1 and 500),
  external_reference text,
  direction text not null check (direction in ('in','out')),
  amount_minor bigint not null check (amount_minor > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  source_line_key text,
  matched_source_type text,
  matched_movement_id uuid,
  matched_account_id uuid,
  matched_at timestamptz,
  matched_by uuid references auth.users(id),
  created_at timestamptz not null default now(),
  constraint cash_reconciliation_lines_session_fk
    foreign key (organization_id, reconciliation_id)
    references public.cash_reconciliations(organization_id, id),
  constraint cash_reconciliation_lines_match_shape check (
    (matched_source_type is null and matched_movement_id is null and matched_account_id is null and matched_at is null and matched_by is null)
    or
    (matched_source_type is not null and matched_movement_id is not null and matched_account_id is not null and matched_at is not null and matched_by is not null)
  ),
  constraint cash_reconciliation_lines_match_source_check
    check (matched_source_type is null or matched_source_type in (
      'sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund'
    ))
);
create unique index cash_reconciliation_lines_source_match_unique
  on public.cash_reconciliation_lines(organization_id, matched_account_id, matched_source_type, matched_movement_id)
  where matched_source_type is not null;
create unique index cash_reconciliation_lines_external_ref_unique
  on public.cash_reconciliation_lines(reconciliation_id, external_reference)
  where external_reference is not null;
create index cash_reconciliation_lines_session_idx
  on public.cash_reconciliation_lines(reconciliation_id, transaction_date, id);

alter table public.cash_reconciliations enable row level security;
alter table public.cash_reconciliation_lines enable row level security;
create policy cash_reconciliations_manager_read on public.cash_reconciliations
  for select to authenticated using (public.can_manage_org(organization_id));
create policy cash_reconciliation_lines_manager_read on public.cash_reconciliation_lines
  for select to authenticated using (public.can_manage_org(organization_id));
revoke insert, update, delete on public.cash_reconciliations from anon, authenticated;
revoke insert, update, delete on public.cash_reconciliation_lines from anon, authenticated;
grant select on public.cash_reconciliations, public.cash_reconciliation_lines to authenticated;

create or replace function public.create_cash_reconciliation(
  target_organization_id uuid,
  target_account_id uuid,
  target_period_start date,
  target_period_end date,
  target_opening_balance_minor bigint,
  target_closing_balance_minor bigint,
  target_currency text
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare account_row public.cash_accounts%rowtype; reconciliation_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_period_start is null or target_period_end is null or target_period_start>target_period_end
    or target_opening_balance_minor is null or target_closing_balance_minor is null
    or target_currency !~ '^[A-Z]{3}$' then
    raise exception 'Invalid statement period, balance or currency' using errcode='22023';
  end if;
  select * into account_row from public.cash_accounts
    where id=target_account_id and organization_id=target_organization_id for update;
  if not found or account_row.status <> 'active' then
    raise exception 'Active treasury account not found' using errcode='P0002';
  end if;
  if account_row.currency<>target_currency then
    raise exception 'Statement currency differs from account currency' using errcode='23514';
  end if;
  if target_period_start<account_row.opening_balance_date then
    raise exception 'Statement period starts before the account opening balance date' using errcode='23514';
  end if;
  if exists (
    select 1 from public.cash_reconciliations r
    where r.account_id=target_account_id and r.organization_id=target_organization_id
      and r.status='closed' and daterange(r.period_start,r.period_end,'[]') && daterange(target_period_start,target_period_end,'[]')
  ) then
    raise exception 'Statement period overlaps a closed reconciliation' using errcode='23P01';
  end if;
  insert into public.cash_reconciliations(
    organization_id,account_id,period_start,period_end,statement_opening_balance_minor,
    statement_closing_balance_minor,currency,created_by
  ) values (
    target_organization_id,target_account_id,target_period_start,target_period_end,
    target_opening_balance_minor,target_closing_balance_minor,target_currency,auth.uid()
  ) returning id into reconciliation_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_opened','cash_reconciliation',reconciliation_id,
    jsonb_build_object('account_id',target_account_id,'period_start',target_period_start,
      'period_end',target_period_end,'currency',target_currency));
  return reconciliation_id;
end;
$$;
revoke all on function public.create_cash_reconciliation(uuid,uuid,date,date,bigint,bigint,text) from public,anon;
grant execute on function public.create_cash_reconciliation(uuid,uuid,date,date,bigint,bigint,text) to authenticated;

create or replace function public.add_cash_reconciliation_line(
  target_organization_id uuid,
  target_reconciliation_id uuid,
  target_transaction_date date,
  target_description text,
  target_external_reference text,
  target_direction text,
  target_amount_minor bigint,
  target_currency text,
  target_source_line_key text default null
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare reconciliation_row public.cash_reconciliations%rowtype; line_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  select * into reconciliation_row from public.cash_reconciliations
    where id=target_reconciliation_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Reconciliation not found' using errcode='P0002'; end if;
  if reconciliation_row.status<>'open' then raise exception 'Reconciliation is closed' using errcode='55000'; end if;
  if target_transaction_date not between reconciliation_row.period_start and reconciliation_row.period_end
    or target_direction not in ('in','out') or target_amount_minor is null or target_amount_minor<=0
    or target_currency<>reconciliation_row.currency
    or length(trim(coalesce(target_description,''))) not between 1 and 500
    or length(coalesce(target_external_reference,''))>160
    or length(coalesce(target_source_line_key,''))>160 then
    raise exception 'Invalid statement line' using errcode='22023';
  end if;
  insert into public.cash_reconciliation_lines(
    organization_id,reconciliation_id,transaction_date,description,external_reference,
    direction,amount_minor,currency,source_line_key
  ) values (
    target_organization_id,target_reconciliation_id,target_transaction_date,trim(target_description),
    nullif(trim(target_external_reference),''),target_direction,target_amount_minor,target_currency,
    nullif(trim(target_source_line_key),'')
  ) returning id into line_id;
  update public.cash_reconciliations set
    matched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=target_reconciliation_id and matched_source_type is not null),
    unmatched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=target_reconciliation_id and matched_source_type is null)
  where id=target_reconciliation_id;
  return line_id;
end;
$$;
revoke all on function public.add_cash_reconciliation_line(uuid,uuid,date,text,text,text,bigint,text,text) from public,anon;
grant execute on function public.add_cash_reconciliation_line(uuid,uuid,date,text,text,text,bigint,text,text) to authenticated;

create or replace function public.match_cash_reconciliation_line(
  target_organization_id uuid,
  target_line_id uuid,
  target_source_type text,
  target_movement_id uuid
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare line_row public.cash_reconciliation_lines%rowtype; reconciliation_row public.cash_reconciliations%rowtype;
  movement_row record; signed_statement numeric; signed_movement numeric;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  select * into line_row from public.cash_reconciliation_lines
    where id=target_line_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Statement line not found' using errcode='P0002'; end if;
  select * into reconciliation_row from public.cash_reconciliations
    where id=line_row.reconciliation_id and organization_id=target_organization_id for update;
  if reconciliation_row.status<>'open' then raise exception 'Reconciliation is closed' using errcode='55000'; end if;
  if line_row.matched_source_type is not null then raise exception 'Statement line is already matched' using errcode='23505'; end if;
  if target_source_type not in ('sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund') then
    raise exception 'Unsupported source movement' using errcode='22023';
  end if;
  select * into movement_row from public.cash_account_movements m
    where m.organization_id=target_organization_id
      and m.account_id=reconciliation_row.account_id
      and m.source_type=target_source_type and m.movement_id=target_movement_id;
  if not found then raise exception 'Movement does not belong to this account' using errcode='P0002'; end if;
  signed_statement := case when line_row.direction='in' then line_row.amount_minor else -line_row.amount_minor end;
  signed_movement := case when movement_row.direction='in' then movement_row.amount_minor else -movement_row.amount_minor end;
  if movement_row.currency<>line_row.currency or movement_row.movement_date<>line_row.transaction_date
    or signed_movement<>signed_statement then
    raise exception 'Statement line and ledger movement do not match exactly' using errcode='23514';
  end if;
  update public.cash_reconciliation_lines set
    matched_source_type=target_source_type,matched_movement_id=target_movement_id,
    matched_account_id=reconciliation_row.account_id,matched_at=now(),matched_by=auth.uid()
  where id=target_line_id;
  update public.cash_reconciliations set
    matched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=reconciliation_row.id and matched_source_type is not null),
    unmatched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=reconciliation_row.id and matched_source_type is null)
  where id=reconciliation_row.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_line_matched','cash_reconciliation_line',target_line_id,
    jsonb_build_object('source_type',target_source_type,'movement_id',target_movement_id));
  return target_line_id;
end;
$$;
revoke all on function public.match_cash_reconciliation_line(uuid,uuid,text,uuid) from public,anon;
grant execute on function public.match_cash_reconciliation_line(uuid,uuid,text,uuid) to authenticated;

create or replace function public.close_cash_reconciliation(
  target_organization_id uuid,
  target_reconciliation_id uuid
) returns numeric
language plpgsql security definer set search_path=pg_catalog,public as $$
declare reconciliation_row public.cash_reconciliations%rowtype;
  remaining_lines bigint; unmatched_ledger_movements bigint; statement_calculated numeric; ledger_balance numeric; difference numeric;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  select * into reconciliation_row from public.cash_reconciliations
    where id=target_reconciliation_id and organization_id=target_organization_id for update;
  if not found then raise exception 'Reconciliation not found' using errcode='P0002'; end if;
  if reconciliation_row.status<>'open' then raise exception 'Reconciliation is already closed' using errcode='55000'; end if;
  select count(*) into remaining_lines from public.cash_reconciliation_lines
    where reconciliation_id=target_reconciliation_id and matched_source_type is null;
  if remaining_lines>0 then raise exception 'All statement lines must be matched before closing' using errcode='23514'; end if;
  select count(*) into unmatched_ledger_movements
  from public.cash_account_movements m
  where m.organization_id=target_organization_id
    and m.account_id=reconciliation_row.account_id
    and m.movement_date between reconciliation_row.period_start and reconciliation_row.period_end
    and not exists (
      select 1 from public.cash_reconciliation_lines l
      where l.organization_id=target_organization_id
        and l.reconciliation_id=target_reconciliation_id
        and l.matched_account_id=m.account_id
        and l.matched_source_type=m.source_type
        and l.matched_movement_id=m.movement_id
    );
  if unmatched_ledger_movements>0 then
    raise exception 'All ledger movements in the statement period must be matched' using errcode='23514';
  end if;
  select reconciliation_row.statement_opening_balance_minor::numeric + coalesce(sum(
    case when direction='in' then amount_minor::numeric else -amount_minor::numeric end
  ),0) into statement_calculated
  from public.cash_reconciliation_lines where reconciliation_id=target_reconciliation_id;
  if statement_calculated<>reconciliation_row.statement_closing_balance_minor then
    raise exception 'Statement lines do not reconcile to the stated closing balance' using errcode='23514';
  end if;
  ledger_balance := public.cash_account_available_balance(reconciliation_row.account_id,reconciliation_row.period_end);
  difference := reconciliation_row.statement_closing_balance_minor::numeric-ledger_balance;
  if difference<>0 then raise exception 'Statement and ledger balances differ; investigate unmatched movements' using errcode='23514'; end if;
  update public.cash_reconciliations set status='closed',closed_by=auth.uid(),closed_at=now(),
    matched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=target_reconciliation_id and matched_source_type is not null),
    unmatched_count=0,ledger_closing_balance_minor=ledger_balance,difference_minor=difference
  where id=target_reconciliation_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_closed','cash_reconciliation',target_reconciliation_id,
    jsonb_build_object('account_id',reconciliation_row.account_id,'period_end',reconciliation_row.period_end,
      'statement_closing_balance_minor',reconciliation_row.statement_closing_balance_minor,
      'ledger_closing_balance_minor',ledger_balance,'difference_minor',difference));
  return difference;
end;
$$;
revoke all on function public.close_cash_reconciliation(uuid,uuid) from public,anon;
grant execute on function public.close_cash_reconciliation(uuid,uuid) to authenticated;
