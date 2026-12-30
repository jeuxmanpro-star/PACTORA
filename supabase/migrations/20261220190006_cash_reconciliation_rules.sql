-- Reusable, explainable reconciliation rules. Rules only classify and suggest; they never post or allocate money.
create table public.cash_reconciliation_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  account_id uuid references public.cash_accounts(id) on delete set null,
  name text not null check (length(trim(name)) between 2 and 120),
  description text not null default '' check (length(description) <= 500),
  direction text not null default 'any' check (direction in ('any','in','out')),
  match_field text not null default 'either' check (match_field in ('description','reference','either')),
  match_operator text not null default 'contains' check (match_operator in ('contains','starts_with','ends_with','exact')),
  match_value text not null check (length(trim(match_value)) between 2 and 120),
  min_amount_minor bigint check (min_amount_minor is null or min_amount_minor >= 0),
  max_amount_minor bigint check (max_amount_minor is null or max_amount_minor >= 0),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  suggested_category text not null check (suggested_category in (
    'bank_fee','interest','bank_transfer','subscription','payroll','tax','customer_receipt',
    'supplier_payment','mobile_money','cash_withdrawal','other'
  )),
  priority integer not null default 100 check (priority between 0 and 1000),
  enabled boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint cash_reconciliation_rules_amount_range check (
    min_amount_minor is null or max_amount_minor is null or min_amount_minor <= max_amount_minor
  ),
  constraint cash_reconciliation_rules_currency_for_amount check (
    (min_amount_minor is null and max_amount_minor is null) or currency is not null
  )
);
create unique index cash_reconciliation_rules_name_unique
  on public.cash_reconciliation_rules(organization_id, lower(name));
create index cash_reconciliation_rules_active_priority_idx
  on public.cash_reconciliation_rules(organization_id, enabled, priority, created_at desc);
create index cash_reconciliation_rules_account_idx
  on public.cash_reconciliation_rules(organization_id, account_id) where enabled;

alter table public.cash_reconciliation_rules enable row level security;
create policy cash_reconciliation_rules_manager_read on public.cash_reconciliation_rules
  for select to authenticated using (public.can_manage_org(organization_id));
revoke insert, update, delete on public.cash_reconciliation_rules from anon, authenticated;
grant select on public.cash_reconciliation_rules to authenticated;

create or replace function public.save_cash_reconciliation_rule(
  target_organization_id uuid,
  target_rule_id uuid,
  target_account_id uuid,
  target_name text,
  target_description text,
  target_direction text,
  target_match_field text,
  target_match_operator text,
  target_match_value text,
  target_min_amount_minor bigint,
  target_max_amount_minor bigint,
  target_currency text,
  target_suggested_category text,
  target_priority integer,
  target_enabled boolean
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare saved_rule_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if length(trim(coalesce(target_name,''))) not between 2 and 120
    or length(coalesce(target_description,'')) > 500
    or target_direction not in ('any','in','out')
    or target_match_field not in ('description','reference','either')
    or target_match_operator not in ('contains','starts_with','ends_with','exact')
    or length(trim(coalesce(target_match_value,''))) not between 2 and 120
    or target_suggested_category not in (
      'bank_fee','interest','bank_transfer','subscription','payroll','tax','customer_receipt',
      'supplier_payment','mobile_money','cash_withdrawal','other'
    )
    or target_priority not between 0 and 1000
    or (target_min_amount_minor is not null and target_min_amount_minor < 0)
    or (target_max_amount_minor is not null and target_max_amount_minor < 0)
    or (target_min_amount_minor is not null and target_max_amount_minor is not null and target_min_amount_minor > target_max_amount_minor)
    or ((target_min_amount_minor is not null or target_max_amount_minor is not null) and target_currency !~ '^[A-Z]{3}$')
    or (target_currency is not null and target_currency !~ '^[A-Z]{3}$') then
    raise exception 'Invalid reconciliation rule' using errcode='22023';
  end if;
  if target_account_id is not null and not exists (
    select 1 from public.cash_accounts a
    where a.id=target_account_id and a.organization_id=target_organization_id
  ) then
    raise exception 'Account does not belong to this organization' using errcode='23503';
  end if;

  if target_rule_id is null then
    insert into public.cash_reconciliation_rules(
      organization_id,account_id,name,description,direction,match_field,match_operator,match_value,
      min_amount_minor,max_amount_minor,currency,suggested_category,priority,enabled,created_by
    ) values (
      target_organization_id,target_account_id,trim(target_name),coalesce(trim(target_description),''),target_direction,
      target_match_field,target_match_operator,trim(target_match_value),target_min_amount_minor,target_max_amount_minor,
      target_currency,target_suggested_category,target_priority,coalesce(target_enabled,true),auth.uid()
    ) returning id into saved_rule_id;
  else
    update public.cash_reconciliation_rules set
      account_id=target_account_id,name=trim(target_name),description=coalesce(trim(target_description),''),
      direction=target_direction,match_field=target_match_field,match_operator=target_match_operator,
      match_value=trim(target_match_value),min_amount_minor=target_min_amount_minor,max_amount_minor=target_max_amount_minor,
      currency=target_currency,suggested_category=target_suggested_category,priority=target_priority,
      enabled=coalesce(target_enabled,true),updated_at=now()
    where id=target_rule_id and organization_id=target_organization_id
    returning id into saved_rule_id;
    if saved_rule_id is null then raise exception 'Rule not found' using errcode='P0002'; end if;
  end if;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_rule_saved','cash_reconciliation_rule',saved_rule_id,
    jsonb_build_object('name',trim(target_name),'category',target_suggested_category,'enabled',coalesce(target_enabled,true)));
  return saved_rule_id;
end;
$$;
revoke all on function public.save_cash_reconciliation_rule(uuid,uuid,uuid,text,text,text,text,text,text,bigint,bigint,text,text,integer,boolean) from public,anon;
grant execute on function public.save_cash_reconciliation_rule(uuid,uuid,uuid,text,text,text,text,text,text,bigint,bigint,text,text,integer,boolean) to authenticated;

create or replace function public.set_cash_reconciliation_rule_enabled(
  target_organization_id uuid,
  target_rule_id uuid,
  target_enabled boolean
) returns void
language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  update public.cash_reconciliation_rules set enabled=target_enabled,updated_at=now()
  where id=target_rule_id and organization_id=target_organization_id;
  if not found then raise exception 'Rule not found' using errcode='P0002'; end if;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_rule_toggled','cash_reconciliation_rule',target_rule_id,
    jsonb_build_object('enabled',target_enabled));
end;
$$;
revoke all on function public.set_cash_reconciliation_rule_enabled(uuid,uuid,boolean) from public,anon;
grant execute on function public.set_cash_reconciliation_rule_enabled(uuid,uuid,boolean) to authenticated;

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
      case when m.direction='in' then 'Sens : entrée' when m.direction='out' then 'Sens : sortie' else 'Sens : indifférent' end,
      case when m.currency is null then 'Devise : toutes' else 'Devise : '||m.currency end,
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
