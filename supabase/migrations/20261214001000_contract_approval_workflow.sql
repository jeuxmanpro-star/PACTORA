-- Four-eyes contract approval: managers may request, a different owner/admin decides.
-- Approval is an internal governance record; it is not a counterparty signature.
alter table public.contract_events
  drop constraint if exists contract_events_event_type_check;
alter table public.contract_events
  add constraint contract_events_event_type_check check (event_type in (
    'contract.created','contract.status_changed','obligation.created',
    'obligation.status_changed','evidence.added',
    'contract.approval_requested','contract.approved',
    'contract.rejected','contract.approval_cancelled'
  ));

create table public.contract_approvals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  contract_id uuid not null,
  requested_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending'
    check (status in ('pending','approved','rejected','cancelled')),
  request_note text check (request_note is null or char_length(request_note) <= 2000),
  decision_note text check (decision_note is null or char_length(decision_note) <= 2000),
  decided_by uuid references auth.users(id) on delete restrict,
  decided_at timestamptz,
  created_at timestamptz not null default now(),
  constraint contract_approvals_contract_fk
    foreign key (contract_id, organization_id)
    references public.contracts(id, organization_id) on delete restrict,
  check (
    (status = 'pending' and decided_by is null and decided_at is null and decision_note is null)
    or
    (status <> 'pending' and decided_by is not null and decided_at is not null)
  )
);
create index contract_approvals_org_created_idx
  on public.contract_approvals(organization_id, created_at desc);
create index contract_approvals_contract_created_idx
  on public.contract_approvals(contract_id, created_at desc);
create unique index contract_approvals_one_pending_per_contract
  on public.contract_approvals(contract_id) where status = 'pending';

alter table public.contract_approvals enable row level security;
revoke all on public.contract_approvals from anon, authenticated;
grant select on public.contract_approvals to authenticated;
create policy contract_approvals_select_managers on public.contract_approvals
for select to authenticated using (public.can_manage_org(organization_id));

create or replace function public.guard_contract_approval_transition()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Contract approval history cannot be deleted' using errcode = '23514';
  end if;
  if old.status <> 'pending'
     or new.status not in ('approved','rejected','cancelled')
     or new.id is distinct from old.id
     or new.organization_id is distinct from old.organization_id
     or new.contract_id is distinct from old.contract_id
     or new.requested_by is distinct from old.requested_by
     or new.request_note is distinct from old.request_note
     or new.created_at is distinct from old.created_at
     or new.decided_by is null or new.decided_at is null then
    raise exception 'Invalid contract approval transition' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_contract_approval_transition() from public;
create trigger contract_approvals_transition_guard
before update or delete on public.contract_approvals
for each row execute function public.guard_contract_approval_transition();

create or replace function public.request_contract_approval(
  target_organization_id uuid,
  target_contract_id uuid,
  target_request_note text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  contract_row public.contracts%rowtype;
  approval_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to request approval' using errcode = '42501';
  end if;
  if target_request_note is not null and char_length(target_request_note) > 2000 then
    raise exception 'Approval request note is too long' using errcode = '22023';
  end if;

  select * into contract_row
  from public.contracts
  where id = target_contract_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;
  if contract_row.status <> 'draft' then
    raise exception 'Only draft contracts can be submitted for approval' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.status = 'active'
      and m.role in ('owner','admin')
      and m.user_id <> actor_id
  ) then
    raise exception 'No independent organization approver is available'
      using errcode = '55000';
  end if;
  if exists (
    select 1 from public.contract_approvals a
    where a.contract_id = target_contract_id and a.status = 'pending'
  ) then
    raise exception 'A contract approval request is already pending' using errcode = '23505';
  end if;

  insert into public.contract_approvals(
    organization_id, contract_id, requested_by, request_note
  ) values (
    target_organization_id, target_contract_id, actor_id, nullif(btrim(target_request_note), '')
  ) returning id into approval_id;

  insert into public.contract_events(
    organization_id, contract_id, event_type, actor_user_id, details
  ) values (
    target_organization_id, target_contract_id, 'contract.approval_requested', actor_id,
    jsonb_build_object('approval_id', approval_id)
  );
  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'contract.approval_requested', 'contract_approval', approval_id,
    jsonb_build_object('contract_id', target_contract_id)
  );
  return approval_id;
end;
$$;
revoke all on function public.request_contract_approval(uuid,uuid,text) from public;
grant execute on function public.request_contract_approval(uuid,uuid,text) to authenticated;

create or replace function public.decide_contract_approval(
  target_organization_id uuid,
  target_approval_id uuid,
  target_decision text,
  target_decision_note text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  contract_row public.contracts%rowtype;
  approval_row public.contract_approvals%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_admin(target_organization_id) then
    raise exception 'An organization owner or administrator must decide contract approvals' using errcode = '42501';
  end if;
  if target_decision not in ('approved','rejected')
     or (target_decision_note is not null and char_length(target_decision_note) > 2000) then
    raise exception 'Invalid contract approval decision' using errcode = '22023';
  end if;

  -- Lock order is contract first, then approval, matching request/cancel paths.
  select c.* into contract_row
  from public.contracts c
  join public.contract_approvals a
    on a.contract_id = c.id and a.organization_id = c.organization_id
  where a.id = target_approval_id and a.organization_id = target_organization_id
  for update of c;
  if not found then
    raise exception 'Contract approval not found' using errcode = 'P0002';
  end if;

  select * into approval_row
  from public.contract_approvals
  where id = target_approval_id and organization_id = target_organization_id
  for update;
  if not found or approval_row.status <> 'pending' then
    raise exception 'This approval request is no longer pending' using errcode = '23514';
  end if;
  if approval_row.requested_by = actor_id then
    raise exception 'The requester cannot approve or reject their own request' using errcode = '42501';
  end if;
  if contract_row.status <> 'draft' then
    raise exception 'Only a draft contract can be approved' using errcode = '23514';
  end if;

  update public.contract_approvals
  set status = target_decision,
      decision_note = nullif(btrim(target_decision_note), ''),
      decided_by = actor_id,
      decided_at = now()
  where id = target_approval_id;

  if target_decision = 'approved' then
    update public.contracts
    set status = 'active', updated_at = now()
    where id = contract_row.id and organization_id = target_organization_id;
  end if;

  insert into public.contract_events(
    organization_id, contract_id, event_type, actor_user_id, details
  ) values (
    target_organization_id, contract_row.id,
    case when target_decision = 'approved' then 'contract.approved' else 'contract.rejected' end,
    actor_id, jsonb_build_object('approval_id', target_approval_id)
  );
  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id,
    case when target_decision = 'approved' then 'contract.approved' else 'contract.rejected' end,
    'contract_approval', target_approval_id,
    jsonb_build_object('contract_id', contract_row.id)
  );
end;
$$;
revoke all on function public.decide_contract_approval(uuid,uuid,text,text) from public;
grant execute on function public.decide_contract_approval(uuid,uuid,text,text) to authenticated;

create or replace function public.cancel_contract_approval_request(
  target_organization_id uuid,
  target_approval_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  contract_row public.contracts%rowtype;
  approval_row public.contract_approvals%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to cancel an approval request' using errcode = '42501';
  end if;

  select c.* into contract_row
  from public.contracts c
  join public.contract_approvals a
    on a.contract_id = c.id and a.organization_id = c.organization_id
  where a.id = target_approval_id and a.organization_id = target_organization_id
  for update of c;
  if not found then
    raise exception 'Contract approval not found' using errcode = 'P0002';
  end if;
  select * into approval_row
  from public.contract_approvals
  where id = target_approval_id and organization_id = target_organization_id
  for update;
  if not found or approval_row.status <> 'pending' then
    raise exception 'This approval request is no longer pending' using errcode = '23514';
  end if;
  if approval_row.requested_by <> actor_id and not public.is_org_admin(target_organization_id) then
    raise exception 'Only the requester or an organization administrator may cancel this request' using errcode = '42501';
  end if;

  update public.contract_approvals
  set status = 'cancelled', decided_by = actor_id, decided_at = now()
  where id = target_approval_id;
  insert into public.contract_events(
    organization_id, contract_id, event_type, actor_user_id, details
  ) values (
    target_organization_id, contract_row.id, 'contract.approval_cancelled', actor_id,
    jsonb_build_object('approval_id', target_approval_id)
  );
  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'contract.approval_cancelled', 'contract_approval', target_approval_id,
    jsonb_build_object('contract_id', contract_row.id)
  );
end;
$$;
revoke all on function public.cancel_contract_approval_request(uuid,uuid) from public;
grant execute on function public.cancel_contract_approval_request(uuid,uuid) to authenticated;

-- Direct status changes cannot bypass the four-eyes approval gate.
create or replace function public.change_contract_status(
  target_organization_id uuid,
  target_contract_id uuid,
  target_status text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  contract_row public.contracts%rowtype;
  pending_approval public.contract_approvals%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'A manager role is required to change contract status' using errcode = '42501';
  end if;
  if target_status not in ('completed','terminated','archived') then
    raise exception 'Use the approval workflow to activate a draft contract' using errcode = '22023';
  end if;

  select * into contract_row
  from public.contracts
  where id = target_contract_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Contract not found' using errcode = 'P0002';
  end if;
  if (contract_row.status = 'draft' and target_status <> 'archived')
     or (contract_row.status = 'active' and target_status not in ('completed','terminated','archived'))
     or contract_row.status in ('completed','terminated','archived') then
    raise exception 'Contract status transition is not permitted' using errcode = '23514';
  end if;
  if target_status = 'completed' and exists (
    select 1 from public.contract_obligations o
    where o.contract_id = target_contract_id
      and o.organization_id = target_organization_id
      and o.status in ('open','in_progress')
  ) then
    raise exception 'All open contract obligations must be fulfilled, waived or cancelled before completion'
      using errcode = '23514';
  end if;

  if contract_row.status = 'draft' and target_status = 'archived' then
    update public.contract_approvals
    set status = 'cancelled', decided_by = actor_id, decided_at = now()
    where contract_id = target_contract_id
      and organization_id = target_organization_id and status = 'pending'
    returning * into pending_approval;
    if found then
      insert into public.contract_events(
        organization_id, contract_id, event_type, actor_user_id, details
      ) values (
        target_organization_id, target_contract_id, 'contract.approval_cancelled', actor_id,
        jsonb_build_object('approval_id', pending_approval.id, 'reason', 'contract_archived')
      );
      insert into public.audit_logs(
        organization_id, actor_user_id, action, entity_type, entity_id, metadata
      ) values (
        target_organization_id, actor_id, 'contract.approval_cancelled',
        'contract_approval', pending_approval.id,
        jsonb_build_object('contract_id', target_contract_id, 'reason', 'contract_archived')
      );
    end if;
  end if;

  update public.contracts
  set status = target_status, updated_at = now()
  where id = target_contract_id;

  insert into public.contract_events(
    organization_id, contract_id, event_type, actor_user_id, details
  ) values (
    target_organization_id, target_contract_id, 'contract.status_changed', actor_id,
    jsonb_build_object('from', contract_row.status, 'to', target_status)
  );
  insert into public.audit_logs(
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'contract.status_changed', 'contract', target_contract_id,
    jsonb_build_object('from', contract_row.status, 'to', target_status)
  );
end;
$$;
revoke all on function public.change_contract_status(uuid,uuid,text) from public;
grant execute on function public.change_contract_status(uuid,uuid,text) to authenticated;
