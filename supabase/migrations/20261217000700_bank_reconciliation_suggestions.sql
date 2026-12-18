-- Ranked, explainable bank reconciliation suggestions. Suggestions never mutate evidence or ledger rows.
create or replace function public.suggest_cash_reconciliation_matches(
  target_organization_id uuid
) returns table (
  reconciliation_id uuid,
  line_id uuid,
  movement_id uuid,
  source_type text,
  movement_date date,
  direction text,
  amount_minor bigint,
  currency text,
  description text,
  confidence_score integer,
  matchable boolean,
  reasons text[]
)
language plpgsql
stable
security definer
set search_path=pg_catalog,public
as $$
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;

  return query
  with candidate_rows as (
    select
      r.id as reconciliation_id,
      l.id as line_id,
      m.movement_id,
      m.source_type,
      m.movement_date,
      m.direction,
      m.amount_minor::bigint as amount_minor,
      m.currency::text as currency,
      m.description,
      (
        case when m.movement_date=l.transaction_date then 35
          else greatest(5,35-abs(m.movement_date-l.transaction_date)*10) end
        + case when m.amount_minor=l.amount_minor then 40
          else greatest(0,40-floor(abs(m.amount_minor::numeric-l.amount_minor::numeric)*100/greatest(l.amount_minor,1))::integer) end
        + case when m.direction=l.direction then 15 else 0 end
        + case when m.currency=l.currency then 10 else 0 end
      )::integer as confidence_score,
      (
        m.movement_date=l.transaction_date
        and m.amount_minor=l.amount_minor
        and m.direction=l.direction
        and m.currency=l.currency
      ) as matchable,
      array[
        case when m.movement_date=l.transaction_date then 'Date identique'
          else 'Écart de date : '||(m.movement_date-l.transaction_date)::text||' jour(s)' end,
        case when m.amount_minor=l.amount_minor then 'Montant identique'
          else 'Écart de montant : '||(m.amount_minor::numeric-l.amount_minor::numeric)::text||' unité(s) mineure(s)' end,
        case when m.direction=l.direction then 'Sens identique' else 'Sens différent' end,
        case when m.currency=l.currency then 'Devise identique' else 'Devise différente' end
      ]::text[] as reasons
    from public.cash_reconciliation_lines l
    join public.cash_reconciliations r
      on r.id=l.reconciliation_id and r.organization_id=l.organization_id
    join public.cash_account_movements m
      on m.organization_id=l.organization_id
      and m.account_id=r.account_id
      and m.currency=l.currency
      and m.movement_date between l.transaction_date-3 and l.transaction_date+3
      and m.source_type in ('sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund')
    where l.organization_id=target_organization_id
      and r.status='open'
      and l.matched_source_type is null
      and abs(m.amount_minor::numeric-l.amount_minor::numeric)<=greatest(100,l.amount_minor::numeric/2)
      and not exists (
        select 1 from public.cash_reconciliation_lines used
        where used.organization_id=m.organization_id
          and used.matched_account_id=m.account_id
          and used.matched_source_type=m.source_type
          and used.matched_movement_id=m.movement_id
      )
  ), ranked as (
    select candidate_rows.*,
      row_number() over(partition by candidate_rows.line_id
        order by candidate_rows.confidence_score desc,
          abs(candidate_rows.movement_date-(select l.transaction_date from public.cash_reconciliation_lines l where l.id=candidate_rows.line_id)),
          abs(candidate_rows.amount_minor::numeric-(select l.amount_minor::numeric from public.cash_reconciliation_lines l where l.id=candidate_rows.line_id)),
          candidate_rows.movement_id) as candidate_rank
    from candidate_rows
  )
  select ranked.reconciliation_id,ranked.line_id,ranked.movement_id,ranked.source_type,
    ranked.movement_date,ranked.direction,ranked.amount_minor,ranked.currency,
    ranked.description,ranked.confidence_score,ranked.matchable,ranked.reasons
  from ranked
  where ranked.candidate_rank<=5
  order by ranked.line_id,ranked.candidate_rank;
end;
$$;

revoke all on function public.suggest_cash_reconciliation_matches(uuid) from public,anon;
grant execute on function public.suggest_cash_reconciliation_matches(uuid) to authenticated;
