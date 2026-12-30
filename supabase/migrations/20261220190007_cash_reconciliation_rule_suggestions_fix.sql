-- Complete the rule suggestion projection with the rule fields used by its matcher and explanations.
create or replace function public.suggest_cash_reconciliation_rules(target_organization_id uuid)
returns table (
  reconciliation_id uuid,
  line_id uuid,
  rule_id uuid,
  rule_name text,
  suggested_category text,
  priority integer,
  transaction_date date,
  description text,
  external_reference text,
  direction text,
  amount_minor bigint,
  currency text,
  confidence_score integer,
  reasons text[]
)
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;

  return query
  with candidates as (
    select
      r.id as rule_id,r.name as rule_name,r.suggested_category,r.priority,
      r.direction as rule_direction,r.match_field,r.match_operator,r.match_value,
      r.currency as rule_currency,r.min_amount_minor,r.max_amount_minor,
      s.id as reconciliation_id,l.id as line_id,l.transaction_date,l.description,l.external_reference,
      l.direction,l.amount_minor,l.currency,
      lower(regexp_replace(trim(l.description), '\s+', ' ', 'g')) as normalized_description,
      lower(regexp_replace(trim(coalesce(l.external_reference,'')), '\s+', ' ', 'g')) as normalized_reference,
      lower(regexp_replace(trim(r.match_value), '\s+', ' ', 'g')) as normalized_value
    from public.cash_reconciliation_rules r
    join public.cash_reconciliations s on s.organization_id=r.organization_id and s.status='open'
      and (r.account_id is null or r.account_id=s.account_id)
    join public.cash_reconciliation_lines l on l.organization_id=s.organization_id and l.reconciliation_id=s.id
    left join lateral (
      select coalesce(sum(a.amount_minor),0)::bigint as allocated_minor
      from public.cash_reconciliation_line_allocations a
      where a.organization_id=l.organization_id and a.line_id=l.id
    ) allocated on true
    where r.organization_id=target_organization_id and r.enabled
      and (r.direction='any' or r.direction=l.direction)
      and (r.currency is null or r.currency=l.currency)
      and (r.min_amount_minor is null or l.amount_minor>=r.min_amount_minor)
      and (r.max_amount_minor is null or l.amount_minor<=r.max_amount_minor)
      and allocated.allocated_minor<l.amount_minor
  ), matched as (
    select c.*,
      case c.match_operator
        when 'contains' then
          case c.match_field when 'description' then strpos(c.normalized_description,c.normalized_value)>0
            when 'reference' then strpos(c.normalized_reference,c.normalized_value)>0
            else strpos(c.normalized_description,c.normalized_value)>0 or strpos(c.normalized_reference,c.normalized_value)>0 end
        when 'starts_with' then
          case c.match_field when 'description' then left(c.normalized_description,length(c.normalized_value))=c.normalized_value
            when 'reference' then left(c.normalized_reference,length(c.normalized_value))=c.normalized_value
            else left(c.normalized_description,length(c.normalized_value))=c.normalized_value or left(c.normalized_reference,length(c.normalized_value))=c.normalized_value end
        when 'ends_with' then
          case c.match_field when 'description' then right(c.normalized_description,length(c.normalized_value))=c.normalized_value
            when 'reference' then right(c.normalized_reference,length(c.normalized_value))=c.normalized_value
            else right(c.normalized_description,length(c.normalized_value))=c.normalized_value or right(c.normalized_reference,length(c.normalized_value))=c.normalized_value end
        when 'exact' then
          case c.match_field when 'description' then c.normalized_description=c.normalized_value
            when 'reference' then c.normalized_reference=c.normalized_value
            else c.normalized_description=c.normalized_value or c.normalized_reference=c.normalized_value end
        else false
      end as does_match
    from candidates c
  )
  select m.reconciliation_id,m.line_id,m.rule_id,m.rule_name,m.suggested_category,m.priority,
    m.transaction_date,m.description,m.external_reference,m.direction,m.amount_minor,m.currency,
    case m.match_operator when 'exact' then 98 when 'starts_with' then 94 when 'ends_with' then 92 else 88 end::integer,
    array[
      'Libellé/référence : '||m.match_field||' '||m.match_operator||' « '||m.match_value||' »',
      case when m.rule_direction='in' then 'Sens : entrée' when m.rule_direction='out' then 'Sens : sortie' else 'Sens : indifférent' end,
      case when m.rule_currency is null then 'Devise : toutes' else 'Devise : '||m.rule_currency end,
      case when m.min_amount_minor is not null or m.max_amount_minor is not null then
        'Montant dans la plage configurée' else 'Montant : sans restriction' end
    ]::text[]
  from matched m where m.does_match
  order by m.priority asc,m.rule_name asc,m.transaction_date desc
  limit 2000;
end;
$$;
revoke all on function public.suggest_cash_reconciliation_rules(uuid) from public,anon;
grant execute on function public.suggest_cash_reconciliation_rules(uuid) to authenticated;
