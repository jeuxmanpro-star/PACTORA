-- Resolve a linked bank-fee investigation only after its real expense/payment has been posted and allocated.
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
  discrepancy_id uuid;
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
  -- A bank-fee investigation is resolved only after the expense, payment and
  -- matching allocation have all succeeded in this same transaction.
  for discrepancy_id in
    select d.id from public.cash_reconciliation_discrepancies d
    where d.organization_id=target_organization_id
      and d.reconciliation_id=session_row.id
      and d.line_id=line_row.id and d.category='bank_fee' and d.status='open'
    for update
  loop
    perform public.resolve_cash_reconciliation_discrepancy(
      target_organization_id,discrepancy_id,'resolved',
      'Frais bancaires comptabilisés dans la dépense et le décaissement Pactora '||expense_id::text||'.'
    );
  end loop;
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
