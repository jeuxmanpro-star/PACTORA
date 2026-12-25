-- Full task lifecycle: assignment, status tracking and immutable activity history.
alter table public.organization_tasks
  add column if not exists assigned_to uuid references auth.users(id) on delete set null,
  add column if not exists updated_by uuid references auth.users(id) on delete set null,
  add column if not exists completed_at timestamptz;

create index if not exists organization_tasks_org_assignee_status
  on public.organization_tasks (organization_id, assigned_to, status, due_at);

create table if not exists public.organization_task_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.organization_tasks(id) on delete cascade,
  actor_user_id uuid references auth.users(id) on delete set null,
  event_type text not null check (event_type in ('created','updated','status_changed','assigned','unassigned','deadline_changed')),
  old_values jsonb not null default '{}'::jsonb,
  new_values jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists organization_task_events_task_recent
  on public.organization_task_events (organization_id, task_id, created_at desc);

alter table public.organization_task_events enable row level security;
revoke all on public.organization_task_events from anon, authenticated;
grant select on public.organization_task_events to authenticated;
grant all on public.organization_task_events to service_role;

drop policy if exists organization_task_events_read_members on public.organization_task_events;
create policy organization_task_events_read_members
  on public.organization_task_events for select to authenticated
  using (public.is_org_member(organization_id));

-- A task can only be assigned to an active member of the same organization.
create or replace function public.guard_organization_task_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.assigned_to is not null and not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = new.organization_id
      and m.user_id = new.assigned_to
      and m.status = 'active'
  ) then
    raise exception 'Task assignee must be an active member of this organization'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' and (
    new.id is distinct from old.id or new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by
    or new.source_workflow_id is distinct from old.source_workflow_id
    or new.source_workflow_run_id is distinct from old.source_workflow_run_id
    or new.source_workflow_node_id is distinct from old.source_workflow_node_id
  ) then
    raise exception 'Task identity and workflow origin are immutable' using errcode = '42501';
  end if;
  new.updated_at := now();
  if new.status = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_organization_task_lifecycle() from public;

drop trigger if exists organization_tasks_guard_lifecycle on public.organization_tasks;
create trigger organization_tasks_guard_lifecycle
before insert or update on public.organization_tasks
for each row execute function public.guard_organization_task_lifecycle();

-- Append-only event history. The service role (workflow engine) and authenticated
-- users both get an accurate actor reference without exposing write access to events.
create or replace function public.record_organization_task_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := coalesce(auth.uid(), new.updated_by, new.created_by);
  old_status text;
  new_status text;
begin
  if tg_op = 'INSERT' then
    insert into public.organization_task_events (
      organization_id, task_id, actor_user_id, event_type, old_values, new_values
    ) values (
      new.organization_id, new.id, actor_id, 'created', '{}'::jsonb,
      jsonb_build_object('title', new.title, 'status', new.status,
        'priority', new.priority, 'assigned_to', new.assigned_to, 'due_at', new.due_at)
    );
    return new;
  end if;

  old_status := old.status;
  new_status := new.status;
  if old.status is distinct from new.status then
    insert into public.organization_task_events (
      organization_id, task_id, actor_user_id, event_type, old_values, new_values
    ) values (
      new.organization_id, new.id, actor_id, 'status_changed',
      jsonb_build_object('status', old.status),
      jsonb_build_object('status', new.status)
    );
  end if;

  if old.assigned_to is distinct from new.assigned_to then
    insert into public.organization_task_events (
      organization_id, task_id, actor_user_id, event_type, old_values, new_values
    ) values (
      new.organization_id, new.id, actor_id,
      case when new.assigned_to is null then 'unassigned' else 'assigned' end,
      jsonb_build_object('assigned_to', old.assigned_to),
      jsonb_build_object('assigned_to', new.assigned_to)
    );
  end if;

  if old.due_at is distinct from new.due_at then
    insert into public.organization_task_events (
      organization_id, task_id, actor_user_id, event_type, old_values, new_values
    ) values (
      new.organization_id, new.id, actor_id, 'deadline_changed',
      jsonb_build_object('due_at', old.due_at),
      jsonb_build_object('due_at', new.due_at)
    );
  end if;

  if old.title is distinct from new.title
     or old.description is distinct from new.description
     or old.priority is distinct from new.priority then
    insert into public.organization_task_events (
      organization_id, task_id, actor_user_id, event_type, old_values, new_values
    ) values (
      new.organization_id, new.id, actor_id, 'updated',
      jsonb_build_object('title', old.title, 'description', old.description, 'priority', old.priority),
      jsonb_build_object('title', new.title, 'description', new.description, 'priority', new.priority)
    );
  end if;
  return new;
end;
$$;
revoke all on function public.record_organization_task_event() from public;

drop trigger if exists organization_tasks_record_event on public.organization_tasks;
create trigger organization_tasks_record_event
after insert or update on public.organization_tasks
for each row execute function public.record_organization_task_event();

-- Keep read access for all active members; only non-viewer roles may create/update.
grant select on public.organization_tasks to authenticated;
grant insert (organization_id, title, description, priority, status, due_at, assigned_to, created_by, updated_by)
  on public.organization_tasks to authenticated;
grant update (title, description, priority, status, due_at, assigned_to, updated_by)
  on public.organization_tasks to authenticated;
revoke delete on public.organization_tasks from authenticated;

drop policy if exists organization_tasks_insert_editors on public.organization_tasks;
create policy organization_tasks_insert_editors
  on public.organization_tasks for insert to authenticated
  with check (
    public.can_edit_org(organization_id)
    and (created_by is null or created_by = (select auth.uid()))
    and (updated_by is null or updated_by = (select auth.uid()))
    and (source_workflow_run_id is null and source_workflow_node_id is null)
  );

drop policy if exists organization_tasks_update_editors on public.organization_tasks;
create policy organization_tasks_update_editors
  on public.organization_tasks for update to authenticated
  using (public.can_edit_org(organization_id))
  with check (
    public.can_edit_org(organization_id)
    and (updated_by is null or updated_by = (select auth.uid()))
  );

-- The task event log is append-only: only trigger execution/service_role can write.

create or replace function public.audit_organization_task_event()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (new.organization_id, new.actor_user_id, 'task.' || new.event_type,
    'organization_task', new.task_id, jsonb_build_object('old', new.old_values, 'new', new.new_values));
  return new;
end;
$$;
revoke all on function public.audit_organization_task_event() from public;
drop trigger if exists organization_task_events_audit on public.organization_task_events;
create trigger organization_task_events_audit after insert on public.organization_task_events
for each row execute function public.audit_organization_task_event();
