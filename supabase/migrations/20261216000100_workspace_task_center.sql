-- PACTORA Task Center: tenant-scoped work items with explicit assignment and audited transitions.
-- Personal and team tasks are distinct from notifications: tasks carry a durable workflow state.

alter table public.user_notifications
  drop constraint if exists user_notifications_notification_type_check;
alter table public.user_notifications
  add constraint user_notifications_notification_type_check
  check (notification_type in (
    'contract_approval','obligation_reminder','obligation_escalation','task_assigned'
  ));

create table public.workspace_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  title text not null,
  description text,
  status text not null default 'open',
  priority text not null default 'normal',
  created_by uuid not null references auth.users(id) on delete restrict,
  assignee_user_id uuid not null references auth.users(id) on delete restrict,
  due_date date,
  timezone text not null default 'Africa/Ouagadougou',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  constraint workspace_tasks_title_length check (char_length(btrim(title)) between 2 and 160),
  constraint workspace_tasks_description_length check (description is null or char_length(description) <= 4000),
  constraint workspace_tasks_status check (status in ('open','in_progress','blocked','completed','cancelled')),
  constraint workspace_tasks_priority check (priority in ('low','normal','high','urgent')),
  constraint workspace_tasks_completion check (
    (status = 'completed' and completed_at is not null)
    or (status <> 'completed' and completed_at is null)
  ),
  constraint workspace_tasks_timezone_length check (char_length(timezone) between 1 and 100)
);

create index workspace_tasks_org_status_due_idx
  on public.workspace_tasks (organization_id, status, due_date, created_at desc);
create index workspace_tasks_assignee_idx
  on public.workspace_tasks (organization_id, assignee_user_id, status, due_date);

alter table public.workspace_tasks enable row level security;
revoke all on public.workspace_tasks from anon, authenticated;
grant select on public.workspace_tasks to authenticated;

create policy workspace_tasks_select_active_members
on public.workspace_tasks for select to authenticated
using (public.is_org_member(organization_id));

create or replace function public.create_workspace_task(
  target_organization_id uuid,
  target_title text,
  target_description text,
  target_priority text,
  target_assignee_user_id uuid,
  target_due_date date,
  target_timezone text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  task_id uuid := gen_random_uuid();
  normalized_title text := btrim(coalesce(target_title,''));
  normalized_description text := nullif(btrim(coalesce(target_description,'')),'');
  assignee_exists boolean;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select m.role into actor_role
  from public.organization_memberships m
  where m.organization_id = target_organization_id
    and m.user_id = actor_id and m.status = 'active';
  if actor_role is null then
    raise exception 'Active organization membership required' using errcode = '42501';
  end if;
  if char_length(normalized_title) not between 2 and 160
     or (normalized_description is not null and char_length(normalized_description) > 4000)
     or coalesce(target_priority,'') not in ('low','normal','high','urgent') then
    raise exception 'Invalid task fields' using errcode = '23514';
  end if;
  if target_timezone is null or not exists (
    select 1 from pg_catalog.pg_timezone_names where name = target_timezone
  ) then
    raise exception 'Invalid IANA timezone' using errcode = '22023';
  end if;
  if target_assignee_user_id is null then
    raise exception 'Task assignee is required' using errcode = '22023';
  end if;
  if target_assignee_user_id <> actor_id and actor_role not in ('owner','admin','manager') then
    raise exception 'Only managers may assign tasks to another member' using errcode = '42501';
  end if;
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = target_assignee_user_id and m.status = 'active'
  ) into assignee_exists;
  if not assignee_exists then
    raise exception 'Task assignee must be an active organization member' using errcode = '23514';
  end if;

  insert into public.workspace_tasks (
    id,organization_id,title,description,priority,created_by,assignee_user_id,due_date,timezone
  ) values (
    task_id,target_organization_id,normalized_title,normalized_description,target_priority,
    actor_id,target_assignee_user_id,target_due_date,target_timezone
  );

  insert into public.audit_logs (organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values (
    target_organization_id,actor_id,'task.created','workspace_task',task_id,
    jsonb_build_object('assignee_user_id',target_assignee_user_id,'priority',target_priority,'due_date',target_due_date)
  );

  if target_assignee_user_id <> actor_id then
    insert into public.user_notifications (
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    ) values (
      target_organization_id,target_assignee_user_id,'task_assigned','Nouvelle tâche attribuée',
      'Une tâche vous a été attribuée : ' || normalized_title,
      '/app/' || target_organization_id::text || '/tasks#task-' || task_id::text,
      'task-assigned:' || task_id::text,
      jsonb_build_object('task_id',task_id,'assigned_by',actor_id)
    ) on conflict (user_id,dedupe_key) do nothing;
  end if;
  return task_id;
end;
$$;
revoke all on function public.create_workspace_task(uuid,text,text,text,uuid,date,text) from public, anon;
grant execute on function public.create_workspace_task(uuid,text,text,text,uuid,date,text) to authenticated;

create or replace function public.update_workspace_task_status(
  target_organization_id uuid,
  target_task_id uuid,
  target_status text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  task_row public.workspace_tasks%rowtype;
  allowed_transition boolean := false;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select m.role into actor_role
  from public.organization_memberships m
  where m.organization_id = target_organization_id
    and m.user_id = actor_id and m.status = 'active';
  if actor_role is null then
    raise exception 'Active organization membership required' using errcode = '42501';
  end if;
  if target_status not in ('open','in_progress','blocked','completed','cancelled') then
    raise exception 'Invalid task status' using errcode = '22023';
  end if;

  select * into task_row
  from public.workspace_tasks
  where id = target_task_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if actor_role not in ('owner','admin','manager') and task_row.assignee_user_id <> actor_id then
    raise exception 'Only the assignee or a manager may update this task' using errcode = '42501';
  end if;

  allowed_transition :=
    (task_row.status = 'open' and target_status in ('in_progress','blocked','completed','cancelled'))
    or (task_row.status = 'in_progress' and target_status in ('open','blocked','completed','cancelled'))
    or (task_row.status = 'blocked' and target_status in ('open','in_progress','completed','cancelled'))
    or (task_row.status = 'completed' and target_status = 'open' and actor_role in ('owner','admin','manager'));
  if not allowed_transition then
    if task_row.status = target_status then return; end if;
    raise exception 'Task status transition is not allowed' using errcode = '23514';
  end if;

  update public.workspace_tasks
  set status = target_status,
      completed_at = case when target_status = 'completed' then now() else null end,
      updated_at = now()
  where id = target_task_id;

  insert into public.audit_logs (organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values (
    target_organization_id,actor_id,
    case when task_row.status = 'completed' and target_status = 'open' then 'task.reopened'
      when target_status = 'completed' then 'task.completed' else 'task.status_changed' end,
    'workspace_task',target_task_id,
    jsonb_build_object('previous_status',task_row.status,'next_status',target_status)
  );
end;
$$;
revoke all on function public.update_workspace_task_status(uuid,uuid,text) from public, anon;
grant execute on function public.update_workspace_task_status(uuid,uuid,text) to authenticated;

create or replace function public.reassign_workspace_task(
  target_organization_id uuid,
  target_task_id uuid,
  target_assignee_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  actor_role text;
  task_row public.workspace_tasks%rowtype;
  assignee_exists boolean;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select m.role into actor_role
  from public.organization_memberships m
  where m.organization_id = target_organization_id
    and m.user_id = actor_id and m.status = 'active';
  if actor_role is null or actor_role not in ('owner','admin','manager') then
    raise exception 'Manager role required to reassign tasks' using errcode = '42501';
  end if;
  select * into task_row from public.workspace_tasks
  where id = target_task_id and organization_id = target_organization_id for update;
  if not found then raise exception 'Task not found' using errcode = 'P0002'; end if;
  if task_row.status in ('completed','cancelled') then
    raise exception 'Closed tasks cannot be reassigned' using errcode = '23514';
  end if;
  select exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = target_assignee_user_id and m.status = 'active'
  ) into assignee_exists;
  if not assignee_exists then
    raise exception 'Assignee must be an active organization member' using errcode = '23514';
  end if;
  if task_row.assignee_user_id = target_assignee_user_id then return; end if;

  update public.workspace_tasks set assignee_user_id = target_assignee_user_id, updated_at = now()
  where id = target_task_id;

  insert into public.audit_logs (organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values (
    target_organization_id,actor_id,'task.reassigned','workspace_task',target_task_id,
    jsonb_build_object('previous_assignee_user_id',task_row.assignee_user_id,'next_assignee_user_id',target_assignee_user_id)
  );

  insert into public.user_notifications (
    organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
  ) values (
    target_organization_id,target_assignee_user_id,'task_assigned','Nouvelle tâche attribuée',
    'Une tâche vous a été attribuée : ' || task_row.title,
    '/app/' || target_organization_id::text || '/tasks#task-' || target_task_id::text,
    'task-reassigned:' || target_task_id::text || ':' || target_assignee_user_id::text,
    jsonb_build_object('task_id',target_task_id,'assigned_by',actor_id)
  ) on conflict (user_id,dedupe_key) do nothing;
end;
$$;
revoke all on function public.reassign_workspace_task(uuid,uuid,uuid) from public, anon;
grant execute on function public.reassign_workspace_task(uuid,uuid,uuid) to authenticated;

create or replace function public.set_workspace_task_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $
begin
  new.updated_at := now();
  return new;
end;
$;
revoke all on function public.set_workspace_task_updated_at() from public;

create trigger workspace_tasks_set_updated_at
before update on public.workspace_tasks
for each row execute function public.set_workspace_task_updated_at();

