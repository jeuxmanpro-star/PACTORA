-- Qualify every output column in the PL/pgSQL RETURN QUERY to avoid ambiguity
-- with RETURNS TABLE output variables in PL/pgSQL.
create or replace function public.suggest_cash_reconciliation_matches(target_organization_id uuid)
returns table(reconciliation_id uuid,line_id uuid,movement_id uuid,source_type text,movement_date date,direction text,amount_minor bigint,remaining_amount_minor bigint,currency text,description text,confidence_score integer,matchable boolean,reasons text[])
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 return query
 with candidates as (
  select r.id as reconciliation_id,l.id as line_id,m.movement_id,m.source_type,m.movement_date,m.direction,m.amount_minor::bigint as amount_minor,
   (m.amount_minor-ma.used_amount)::bigint as remaining_amount_minor,m.currency::text as currency,m.description,
   (case when m.movement_date=l.transaction_date then 35 else greatest(5,35-abs(m.movement_date-l.transaction_date)*10) end
    +case when m.amount_minor-ma.used_amount=l.amount_minor-la.used_amount then 40 else greatest(0,40-floor(abs((m.amount_minor-ma.used_amount)-(l.amount_minor-la.used_amount))*100/greatest(l.amount_minor-la.used_amount,1))::integer) end
    +case when m.direction=l.direction then 15 else 0 end+case when m.currency=l.currency then 10 else 0 end)::integer as confidence_score,
   (m.movement_date=l.transaction_date and m.direction=l.direction and m.currency=l.currency and m.amount_minor-ma.used_amount=l.amount_minor-la.used_amount) as matchable,
   array[case when m.movement_date=l.transaction_date then 'Date identique' else 'Écart de date' end,
    case when m.amount_minor-ma.used_amount=l.amount_minor-la.used_amount then 'Reste identique' else 'Reste disponible : '||(m.amount_minor-ma.used_amount)::text end,
    case when m.direction=l.direction then 'Sens identique' else 'Sens différent' end,
    case when m.currency=l.currency then 'Devise identique' else 'Devise différente' end]::text[] as reasons
  from public.cash_reconciliation_lines l
  join public.cash_reconciliations r on r.id=l.reconciliation_id and r.organization_id=l.organization_id
  join public.cash_account_movements m on m.organization_id=l.organization_id and m.account_id=r.account_id and m.currency=l.currency
   and m.movement_date between l.transaction_date-3 and l.transaction_date+3
   and m.source_type in('sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund')
  cross join lateral(select coalesce(sum(a.amount_minor),0)::numeric as used_amount from public.cash_reconciliation_line_allocations a where a.line_id=l.id) la
  cross join lateral(select coalesce(sum(a.amount_minor),0)::numeric as used_amount
   from public.cash_reconciliation_line_allocations a
   join public.cash_reconciliations rr on rr.id=a.reconciliation_id and rr.organization_id=a.organization_id
   where a.organization_id=m.organization_id and rr.account_id=m.account_id and a.source_type=m.source_type and a.movement_id=m.movement_id) ma
  where l.organization_id=target_organization_id and r.status='open' and l.amount_minor>la.used_amount and m.amount_minor>ma.used_amount
 ), ranked as (
  select c.*,row_number() over(partition by c.line_id order by c.confidence_score desc,
   abs(c.movement_date-(select l.transaction_date from public.cash_reconciliation_lines l where l.id=c.line_id)),c.movement_id) as rn
  from candidates c
 )
 select ranked.reconciliation_id,ranked.line_id,ranked.movement_id,ranked.source_type,ranked.movement_date,
  ranked.direction,ranked.amount_minor,ranked.remaining_amount_minor,ranked.currency,ranked.description,
  ranked.confidence_score,ranked.matchable,ranked.reasons
 from ranked where ranked.rn<=5 order by ranked.line_id,ranked.rn;
end;
$$;
revoke all on function public.suggest_cash_reconciliation_matches(uuid) from public,anon;
grant execute on function public.suggest_cash_reconciliation_matches(uuid) to authenticated;
