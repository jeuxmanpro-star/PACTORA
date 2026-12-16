-- PACTORA automation approval lifecycle: durable requests, authorized decisions and safe resume.

alter table public.automation_execution_actions
  add constraint automation_execution_actions_org_id_unique unique (organization_id, id);

create table public.automation_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  execution_id uuid not null,
  action_id uuid not null,
  requested_by uuid not null,
  approver_user_id uuid,
  state text not null default 'pending'
    check (state in ('pending','approved','rejected','expired','cancelled')),
  title text not null check (char_length(btrim(title)) between 2 and 140),
  description text check (description is null or char_length(description) <= 1000),
  decision_note text check (decision_note is null or char_length(decision_note) <= 500),
  expires_at timestamptz not null,
  decided_by uuid,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint automation_approvals_action_fk foreign key (organization_id,action_id)
    references public.automation_execution_actions(organization_id,id) on delete restrict,
  constraint automation_approvals_execution_fk foreign key (organization_id,execution_id)
    references public.automation_executions(organization_id,id) on delete restrict,
  constraint automation_approvals_requester_member foreign key (organization_id,requested_by)
    references public.organization_memberships(organization_id,user_id) on delete restrict,
  constraint automation_approvals_approver_member foreign key (organization_id,approver_user_id)
    references public.organization_memberships(organization_id,user_id) on delete restrict,
  constraint automation_approvals_decider_member foreign key (organization_id,decided_by)
    references public.organization_memberships(organization_id,user_id) on delete restrict,
  constraint automation_approvals_action_unique unique (action_id),
  constraint automation_approvals_id_org_unique unique (organization_id,id),
  constraint automation_approvals_decision_consistency check (
    (state = 'pending' and decided_by is null and decided_at is null)
    or (state = 'expired' and decided_by is null and decided_at is not null)
    or (state in ('approved','rejected','cancelled') and decided_by is not null and decided_at is not null)
  )
);

create index automation_approvals_pending_idx
  on public.automation_approvals(organization_id,expires_at) where state = 'pending';

alter table public.automation_approvals enable row level security;
revoke all on public.automation_approvals from anon,authenticated;
grant select,insert,update on public.automation_approvals to service_role;
grant select on public.automation_approvals to authenticated;

create policy automation_approvals_manager_read on public.automation_approvals
for select to authenticated using (
  exists (select 1 from public.organization_memberships m
    where m.organization_id = automation_approvals.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager'))
);

create or replace function public.create_automation_approval_request()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog,public
as $$
declare
  requester_id uuid;
  target_approver uuid;
  approval_id uuid;
  expiry_days integer;
  approval_title text;
  approval_description text;
begin
  if new.state <> 'awaiting_approval' or old.state = 'awaiting_approval' then return new; end if;

  select r.owner_id into requester_id
  from public.automation_executions e
  join public.automation_rules r on r.id=e.rule_id and r.organization_id=e.organization_id
  where e.id=new.execution_id and e.organization_id=new.organization_id;
  if not found then raise exception 'Automation approval execution context is missing' using errcode='23503'; end if;

  target_approver := nullif(new.action_config ->> 'approver_user_id','')::uuid;
  expiry_days := coalesce(nullif(new.action_config ->> 'expires_in_days','')::integer,7);
  if expiry_days not between 1 and 30 then
    raise exception 'Approval expiry must be between 1 and 30 days' using errcode='22023';
  end if;
  if target_approver is not null and not exists (
    select 1 from public.organization_memberships m
    where m.organization_id=new.organization_id and m.user_id=target_approver
      and m.status='active' and m.role in ('owner','admin','manager')
  ) then raise exception 'Approval reviewer must be an active organization manager' using errcode='42501'; end if;

  approval_title := coalesce(nullif(btrim(new.action_config ->> 'title'),''),'Approval required');
  approval_description := nullif(btrim(new.action_config ->> 'description'),'');
  insert into public.automation_approvals(
    organization_id,execution_id,action_id,requested_by,approver_user_id,title,description,expires_at
  ) values (
    new.organization_id,new.execution_id,new.id,requester_id,target_approver,
    approval_title,approval_description,now()+make_interval(days=>expiry_days)
  ) returning id into approval_id;

  insert into public.user_notifications(
    organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
  )
  select new.organization_id,m.user_id,'automation_notice',approval_title,
    coalesce(approval_description,'An automation action requires your review.'),
    '/app/'||new.organization_id::text||'/automations/approvals',
    'automation-approval:'||approval_id::text||':'||m.user_id::text,
    jsonb_build_object('approval_id',approval_id,'execution_id',new.execution_id)
  from public.organization_memberships m
  where m.organization_id=new.organization_id and m.status='active'
    and m.role in ('owner','admin','manager')
    and (target_approver is null or m.user_id=target_approver)
  on conflict(user_id,dedupe_key) do nothing;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(new.organization_id,requester_id,'automation.approval_requested','automation_approval',approval_id,
    jsonb_build_object('execution_id',new.execution_id,'action_id',new.id,'expires_at',now()+make_interval(days=>expiry_days)));
  return new;
end;
$$;

revoke all on function public.create_automation_approval_request()
from public,anon,authenticated,service_role;
drop trigger if exists automation_approval_request_created on public.automation_execution_actions;
create trigger automation_approval_request_created
after update of state on public.automation_execution_actions
for each row execute function public.create_automation_approval_request();

create or replace function public.decide_automation_approval(
  target_organization_id uuid,
  target_approval_id uuid,
  approve boolean,
  decision_note text default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog,public
as $$
declare
  actor_id uuid := auth.uid();
  approval_row public.automation_approvals%rowtype;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if approve is null then raise exception 'A decision is required' using errcode='22023'; end if;
  if decision_note is not null and char_length(decision_note)>500 then
    raise exception 'Decision note is too long' using errcode='22023';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id=target_organization_id and m.user_id=actor_id
      and m.status='active' and m.role in ('owner','admin','manager')
  ) then raise exception 'Manager permission required' using errcode='42501'; end if;

  select * into approval_row from public.automation_approvals a
  where a.id=target_approval_id and a.organization_id=target_organization_id for update;
  if not found then raise exception 'Approval request not found' using errcode='P0002'; end if;
  if approval_row.state<>'pending' then
    raise exception 'Approval request is no longer pending' using errcode='55000';
  end if;
  if approval_row.approver_user_id is not null and approval_row.approver_user_id<>actor_id then
    raise exception 'This approval is assigned to another reviewer' using errcode='42501';
  end if;

  if approval_row.expires_at<=now() then
    update public.automation_approvals set state='expired',decided_at=now()
      where id=approval_row.id;
    update public.automation_execution_actions
      set state='skipped',finished_at=now(),failure_code='approval_expired'
      where id=approval_row.action_id and organization_id=target_organization_id and state='awaiting_approval';
    update public.automation_execution_actions set state='skipped',finished_at=now()
      where execution_id=approval_row.execution_id and organization_id=target_organization_id and state='pending';
    update public.automation_executions
      set state='expired',finished_at=now(),failure_code='approval_expired'
      where id=approval_row.execution_id and organization_id=target_organization_id and state='awaiting_approval';
    return jsonb_build_object('approval_id',approval_row.id,'state','expired','execution_state','expired');
  end if;

  update public.automation_approvals
  set state=case when approve then 'approved' else 'rejected' end,
      decided_by=actor_id,decided_at=now(),decision_note=nullif(btrim(decision_note),'')
  where id=approval_row.id;

  if approve then
    update public.automation_execution_actions
    set state='succeeded',finished_at=now(),
        output_reference=jsonb_build_object('approval_id',approval_row.id,'decision','approved')
    where id=approval_row.action_id and organization_id=target_organization_id and state='awaiting_approval';
    update public.automation_executions
    set state='queued',finished_at=null,failure_code=null
    where id=approval_row.execution_id and organization_id=target_organization_id and state='awaiting_approval';
  else
    update public.automation_execution_actions
    set state='failed',finished_at=now(),failure_code='approval_rejected'
    where id=approval_row.action_id and organization_id=target_organization_id and state='awaiting_approval';
    update public.automation_execution_actions set state='skipped',finished_at=now()
    where execution_id=approval_row.execution_id and organization_id=target_organization_id and state='pending';
    update public.automation_executions
    set state='failed',finished_at=now(),failure_code='approval_rejected'
    where id=approval_row.execution_id and organization_id=target_organization_id and state='awaiting_approval';
  end if;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor_id,
    case when approve then 'automation.approval_approved' else 'automation.approval_rejected' end,
    'automation_approval',approval_row.id,
    jsonb_build_object('execution_id',approval_row.execution_id,'decision_note',nullif(btrim(decision_note),'')));
  return jsonb_build_object('approval_id',approval_row.id,
    'state',case when approve then 'approved' else 'rejected' end,
    'execution_state',case when approve then 'queued' else 'failed' end);
end;
$$;

revoke all on function public.decide_automation_approval(uuid,uuid,boolean,text) from public,anon;
grant execute on function public.decide_automation_approval(uuid,uuid,boolean,text) to authenticated;

create or replace function public.expire_automation_approvals(batch_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path = pg_catalog,public
as $$
declare
  approval_row record;
  expired_count integer:=0;
begin
  if coalesce(auth.jwt()->>'role','')<>'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  if batch_limit is null or batch_limit<1 or batch_limit>500 then
    raise exception 'Batch limit must be between 1 and 500' using errcode='22023';
  end if;

  for approval_row in
    select a.id,a.organization_id,a.action_id,a.execution_id
    from public.automation_approvals a
    where a.state='pending' and a.expires_at<=now()
    order by a.expires_at,a.id
    limit batch_limit for update skip locked
  loop
    update public.automation_approvals set state='expired',decided_at=now()
      where id=approval_row.id and state='pending';
    update public.automation_execution_actions
      set state='skipped',finished_at=now(),failure_code='approval_expired'
      where id=approval_row.action_id and organization_id=approval_row.organization_id and state='awaiting_approval';
    update public.automation_execution_actions set state='skipped',finished_at=now()
      where execution_id=approval_row.execution_id and organization_id=approval_row.organization_id and state='pending';
    update public.automation_executions
      set state='expired',finished_at=now(),failure_code='approval_expired'
      where id=approval_row.execution_id and organization_id=approval_row.organization_id and state='awaiting_approval';
    expired_count:=expired_count+1;
  end loop;
  return expired_count;
end;
$$;

revoke all on function public.expire_automation_approvals(integer) from public,anon,authenticated;
grant execute on function public.expire_automation_approvals(integer) to service_role;
