-- Partial and grouped allocations for immutable treasury movements.
create table public.cash_reconciliation_line_allocations (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 reconciliation_id uuid not null,
 line_id uuid not null,
 source_type text not null check(source_type in('sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund')),
 movement_id uuid not null,
 amount_minor bigint not null check(amount_minor>0),
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 foreign key(organization_id,reconciliation_id) references public.cash_reconciliations(organization_id,id) on delete restrict,
 foreign key(line_id,reconciliation_id,organization_id) references public.cash_reconciliation_lines(id,reconciliation_id,organization_id) on delete restrict,
 unique(line_id,source_type,movement_id)
);
create index cash_reconciliation_allocations_session_idx on public.cash_reconciliation_line_allocations(organization_id,reconciliation_id,line_id);
create index cash_reconciliation_allocations_movement_idx on public.cash_reconciliation_line_allocations(organization_id,source_type,movement_id);
alter table public.cash_reconciliation_line_allocations enable row level security;
create policy cash_reconciliation_allocations_manager_read on public.cash_reconciliation_line_allocations for select to authenticated using(public.can_manage_org(organization_id));
revoke insert,update,delete on public.cash_reconciliation_line_allocations from anon,authenticated;
grant select on public.cash_reconciliation_line_allocations to authenticated;

alter table public.cash_reconciliation_lines drop constraint cash_reconciliation_lines_match_source_check;
alter table public.cash_reconciliation_lines add constraint cash_reconciliation_lines_match_source_check
 check(matched_source_type is null or matched_source_type in('sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund','split_allocation'));
insert into public.cash_reconciliation_line_allocations(organization_id,reconciliation_id,line_id,source_type,movement_id,amount_minor,created_by,created_at)
select organization_id,reconciliation_id,id,matched_source_type,matched_movement_id,amount_minor,coalesce(matched_by,created_by),coalesce(matched_at,created_at)
from public.cash_reconciliation_lines where matched_source_type is not null
on conflict(line_id,source_type,movement_id) do nothing;

create or replace function public.allocate_cash_reconciliation_movement(
 target_organization_id uuid,target_line_id uuid,target_source_type text,target_movement_id uuid,target_amount_minor bigint
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare l public.cash_reconciliation_lines%rowtype; r public.cash_reconciliations%rowtype; m record;
 line_total numeric; movement_total numeric; allocation_count integer; first_source text; first_movement uuid;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 if target_source_type not in('sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund') or target_amount_minor is null or target_amount_minor<=0 then
  raise exception 'Invalid allocation' using errcode='22023';
 end if;
 select * into l from public.cash_reconciliation_lines where id=target_line_id and organization_id=target_organization_id for update;
 if not found then raise exception 'Statement line not found' using errcode='P0002'; end if;
 select * into r from public.cash_reconciliations where id=l.reconciliation_id and organization_id=target_organization_id for update;
 if r.status<>'open' then raise exception 'Reconciliation is closed' using errcode='55000'; end if;
 perform pg_advisory_xact_lock(hashtextextended(target_organization_id::text||':'||r.account_id::text||':'||target_source_type||':'||target_movement_id::text,0));
 select * into m from public.cash_account_movements where organization_id=target_organization_id and account_id=r.account_id and source_type=target_source_type and movement_id=target_movement_id;
 if not found then raise exception 'Movement does not belong to this account' using errcode='P0002'; end if;
 if m.currency<>l.currency or m.currency<>r.currency or m.direction<>l.direction or m.movement_date<>l.transaction_date or m.movement_date not between r.period_start and r.period_end then
  raise exception 'Account, date, direction and currency must match' using errcode='23514';
 end if;
 select coalesce(sum(amount_minor),0) into line_total from public.cash_reconciliation_line_allocations where line_id=l.id;
 select coalesce(sum(a.amount_minor),0) into movement_total from public.cash_reconciliation_line_allocations a
  join public.cash_reconciliations rr on rr.id=a.reconciliation_id and rr.organization_id=a.organization_id
  where a.organization_id=target_organization_id and rr.account_id=r.account_id and a.source_type=target_source_type and a.movement_id=target_movement_id;
 if line_total+target_amount_minor>l.amount_minor then raise exception 'Allocation exceeds statement line remainder' using errcode='23514'; end if;
 if movement_total+target_amount_minor>m.amount_minor then raise exception 'Allocation exceeds ledger movement remainder' using errcode='23514'; end if;
 insert into public.cash_reconciliation_line_allocations(organization_id,reconciliation_id,line_id,source_type,movement_id,amount_minor,created_by)
 values(target_organization_id,r.id,l.id,target_source_type,target_movement_id,target_amount_minor,auth.uid());
 select coalesce(sum(amount_minor),0),count(*) into line_total,allocation_count from public.cash_reconciliation_line_allocations where line_id=l.id;
 if line_total=l.amount_minor then
  if allocation_count=1 and line_total=m.amount_minor then
   update public.cash_reconciliation_lines set matched_source_type=target_source_type,matched_movement_id=target_movement_id,matched_account_id=r.account_id,matched_at=now(),matched_by=auth.uid() where id=l.id;
  else
   update public.cash_reconciliation_lines set matched_source_type='split_allocation',matched_movement_id=l.id,matched_account_id=r.account_id,matched_at=now(),matched_by=auth.uid() where id=l.id;
  end if;
 else
  update public.cash_reconciliation_lines set matched_source_type=null,matched_movement_id=null,matched_account_id=null,matched_at=null,matched_by=null where id=l.id;
 end if;
 update public.cash_reconciliations set matched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=r.id and matched_source_type is not null),
  unmatched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=r.id and matched_source_type is null) where id=r.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'treasury.reconciliation_allocation_created','cash_reconciliation_line',l.id,jsonb_build_object('source_type',target_source_type,'movement_id',target_movement_id,'amount_minor',target_amount_minor));
 return l.id;
end;
$$;
revoke all on function public.allocate_cash_reconciliation_movement(uuid,uuid,text,uuid,bigint) from public,anon;
grant execute on function public.allocate_cash_reconciliation_movement(uuid,uuid,text,uuid,bigint) to authenticated;

create or replace function public.remove_cash_reconciliation_allocation(target_organization_id uuid,target_allocation_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare a public.cash_reconciliation_line_allocations%rowtype; l public.cash_reconciliation_lines%rowtype; r public.cash_reconciliations%rowtype; total numeric;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 select * into a from public.cash_reconciliation_line_allocations where id=target_allocation_id and organization_id=target_organization_id for update;
 if not found then raise exception 'Allocation not found' using errcode='P0002'; end if;
 select * into l from public.cash_reconciliation_lines where id=a.line_id for update;
 select * into r from public.cash_reconciliations where id=a.reconciliation_id and organization_id=target_organization_id for update;
 if r.status<>'open' then raise exception 'Closed reconciliation is immutable' using errcode='55000'; end if;
 perform pg_advisory_xact_lock(hashtextextended(target_organization_id::text||':'||r.account_id::text||':'||a.source_type||':'||a.movement_id::text,0));
 delete from public.cash_reconciliation_line_allocations where id=target_allocation_id;
 select coalesce(sum(amount_minor),0) into total from public.cash_reconciliation_line_allocations where line_id=l.id;
 update public.cash_reconciliation_lines set matched_source_type=null,matched_movement_id=null,matched_account_id=null,matched_at=null,matched_by=null where id=l.id;
 if total=l.amount_minor then
  update public.cash_reconciliation_lines set matched_source_type='split_allocation',matched_movement_id=l.id,matched_account_id=r.account_id,matched_at=now(),matched_by=auth.uid() where id=l.id;
 end if;
 update public.cash_reconciliations set matched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=r.id and matched_source_type is not null),
  unmatched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=r.id and matched_source_type is null) where id=r.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'treasury.reconciliation_allocation_removed','cash_reconciliation_line',l.id,jsonb_build_object('allocation_id',a.id,'source_type',a.source_type,'movement_id',a.movement_id,'amount_minor',a.amount_minor));
 return l.id;
end;
$$;
revoke all on function public.remove_cash_reconciliation_allocation(uuid,uuid) from public,anon;
grant execute on function public.remove_cash_reconciliation_allocation(uuid,uuid) to authenticated;

create or replace function public.match_cash_reconciliation_line(target_organization_id uuid,target_line_id uuid,target_source_type text,target_movement_id uuid)
returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare remaining bigint;
begin
 select amount_minor-coalesce((select sum(amount_minor) from public.cash_reconciliation_line_allocations where line_id=target_line_id),0)
 into remaining from public.cash_reconciliation_lines where id=target_line_id and organization_id=target_organization_id;
 if remaining is null or remaining<=0 then raise exception 'Statement line has no remaining amount' using errcode='23514'; end if;
 return public.allocate_cash_reconciliation_movement(target_organization_id,target_line_id,target_source_type,target_movement_id,remaining);
end;
$$;
revoke all on function public.match_cash_reconciliation_line(uuid,uuid,text,uuid) from public,anon;
grant execute on function public.match_cash_reconciliation_line(uuid,uuid,text,uuid) to authenticated;

create or replace function public.close_cash_reconciliation(target_organization_id uuid,target_reconciliation_id uuid)
returns numeric language plpgsql security definer set search_path=pg_catalog,public as $$
declare r public.cash_reconciliations%rowtype; remaining_lines bigint; remaining_movements bigint; statement_total numeric; ledger_total numeric; diff numeric;
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 select * into r from public.cash_reconciliations where id=target_reconciliation_id and organization_id=target_organization_id for update;
 if not found then raise exception 'Reconciliation not found' using errcode='P0002'; end if;
 if r.status<>'open' then raise exception 'Reconciliation already closed' using errcode='55000'; end if;
 select count(*) into remaining_lines from public.cash_reconciliation_lines l where l.reconciliation_id=r.id
  and coalesce((select sum(a.amount_minor) from public.cash_reconciliation_line_allocations a where a.line_id=l.id),0)<>l.amount_minor;
 if remaining_lines>0 then raise exception 'Every statement line must be fully allocated before closing' using errcode='23514'; end if;
 select count(*) into remaining_movements from public.cash_account_movements m where m.organization_id=target_organization_id and m.account_id=r.account_id
  and m.movement_date between r.period_start and r.period_end
  and coalesce((select sum(a.amount_minor) from public.cash_reconciliation_line_allocations a join public.cash_reconciliations rr on rr.id=a.reconciliation_id and rr.organization_id=a.organization_id
   where a.organization_id=m.organization_id and rr.account_id=m.account_id and a.source_type=m.source_type and a.movement_id=m.movement_id),0)<>m.amount_minor;
 if remaining_movements>0 then raise exception 'Every ledger movement in the period must be fully allocated before closing' using errcode='23514'; end if;
 select r.statement_opening_balance_minor::numeric+coalesce(sum(case when direction='in' then amount_minor::numeric else -amount_minor::numeric end),0)
 into statement_total from public.cash_reconciliation_lines where reconciliation_id=r.id;
 if statement_total<>r.statement_closing_balance_minor then raise exception 'Statement lines do not equal the declared closing balance' using errcode='23514'; end if;
 ledger_total:=public.cash_account_available_balance(r.account_id,r.period_end); diff:=r.statement_closing_balance_minor::numeric-ledger_total;
 if diff<>0 then raise exception 'Statement and ledger balances differ' using errcode='23514'; end if;
 update public.cash_reconciliations set status='closed',closed_by=auth.uid(),closed_at=now(),matched_count=(select count(*) from public.cash_reconciliation_lines where reconciliation_id=r.id),unmatched_count=0,ledger_closing_balance_minor=ledger_total,difference_minor=diff where id=r.id;
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(target_organization_id,auth.uid(),'treasury.reconciliation_closed','cash_reconciliation',r.id,jsonb_build_object('account_id',r.account_id,'period_end',r.period_end,'statement_closing_balance_minor',r.statement_closing_balance_minor,'ledger_closing_balance_minor',ledger_total,'difference_minor',diff,'allocation_mode',true));
 return diff;
end;
$$;
revoke all on function public.close_cash_reconciliation(uuid,uuid) from public,anon;
grant execute on function public.close_cash_reconciliation(uuid,uuid) to authenticated;

drop function public.suggest_cash_reconciliation_matches(uuid);
create function public.suggest_cash_reconciliation_matches(target_organization_id uuid)
returns table(reconciliation_id uuid,line_id uuid,movement_id uuid,source_type text,movement_date date,direction text,amount_minor bigint,remaining_amount_minor bigint,currency text,description text,confidence_score integer,matchable boolean,reasons text[])
language plpgsql stable security definer set search_path=pg_catalog,public as $$
begin
 if auth.uid() is null or not public.can_manage_org(target_organization_id) then raise exception 'Manager role required' using errcode='42501'; end if;
 return query
 with candidates as (
  select r.id reconciliation_id,l.id line_id,m.movement_id,m.source_type,m.movement_date,m.direction,m.amount_minor::bigint amount_minor,
   (m.amount_minor-ma.used_amount)::bigint remaining_amount_minor,m.currency::text currency,m.description,
   (case when m.movement_date=l.transaction_date then 35 else greatest(5,35-abs(m.movement_date-l.transaction_date)*10) end
    +case when m.amount_minor-ma.used_amount=l.amount_minor-la.used_amount then 40 else greatest(0,40-floor(abs((m.amount_minor-ma.used_amount)-(l.amount_minor-la.used_amount))*100/greatest(l.amount_minor-la.used_amount,1))::integer) end
    +case when m.direction=l.direction then 15 else 0 end+case when m.currency=l.currency then 10 else 0 end)::integer confidence_score,
   (m.movement_date=l.transaction_date and m.direction=l.direction and m.currency=l.currency and m.amount_minor-ma.used_amount=l.amount_minor-la.used_amount) matchable,
   array[case when m.movement_date=l.transaction_date then 'Date identique' else 'Écart de date' end,
    case when m.amount_minor-ma.used_amount=l.amount_minor-la.used_amount then 'Reste identique' else 'Reste disponible : '||(m.amount_minor-ma.used_amount)::text end,
    case when m.direction=l.direction then 'Sens identique' else 'Sens différent' end,
    case when m.currency=l.currency then 'Devise identique' else 'Devise différente' end]::text[] reasons
  from public.cash_reconciliation_lines l join public.cash_reconciliations r on r.id=l.reconciliation_id and r.organization_id=l.organization_id
  join public.cash_account_movements m on m.organization_id=l.organization_id and m.account_id=r.account_id and m.currency=l.currency
   and m.movement_date between l.transaction_date-3 and l.transaction_date+3
   and m.source_type in('sales_payment','sales_refund','expense_payment','cash_transfer','supplier_credit_note_cash_refund')
  cross join lateral(select coalesce(sum(a.amount_minor),0)::numeric used_amount from public.cash_reconciliation_line_allocations a where a.line_id=l.id) la
  cross join lateral(select coalesce(sum(a.amount_minor),0)::numeric used_amount from public.cash_reconciliation_line_allocations a join public.cash_reconciliations rr on rr.id=a.reconciliation_id and rr.organization_id=a.organization_id
   where a.organization_id=m.organization_id and rr.account_id=m.account_id and a.source_type=m.source_type and a.movement_id=m.movement_id) ma
  where l.organization_id=target_organization_id and r.status='open' and l.amount_minor>la.used_amount and m.amount_minor>ma.used_amount
   and abs((m.amount_minor-ma.used_amount)-(l.amount_minor-la.used_amount))<=greatest(100,(l.amount_minor-la.used_amount)/2)
 ), ranked as(select c.*,row_number() over(partition by c.line_id order by c.confidence_score desc,abs(c.movement_date-(select l.transaction_date from public.cash_reconciliation_lines l where l.id=c.line_id)),c.movement_id) rn from candidates c)
 select reconciliation_id,line_id,movement_id,source_type,movement_date,direction,amount_minor,remaining_amount_minor,currency,description,confidence_score,matchable,reasons from ranked where rn<=5 order by line_id,rn;
end;
$$;
revoke all on function public.suggest_cash_reconciliation_matches(uuid) from public,anon;
grant execute on function public.suggest_cash_reconciliation_matches(uuid) to authenticated;
