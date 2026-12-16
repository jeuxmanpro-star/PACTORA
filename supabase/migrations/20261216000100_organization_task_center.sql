-- Organization task center: tenant-scoped assignment, lifecycle and audit.
-- Local due times are converted to UTC using the explicitly selected IANA timezone.

create table public.organization_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  title text not null,
  description text,
  status text not null default 'open' check (status in ('open','in_progress','blocked','completed','cancelled')),
  priority text not null default 'normal' check (priority in ('low','normal','high','urgent')),
  creator_id uuid not null,
  assignee_id uuid not null,
  due_at timestamptz,
  timezone text not null default 'UTC',
  source_type text not null default 'manual' check (source_type in ('manual','system','automation')),
  source_event_id uuid,
  linked_object_type text,
  linked_object_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  completed_at timestamptz,
  cancelled_at timestamptz,
  constraint organization_tasks_title_length check (char_length(btrim(title)) between 2 and 160),
  constraint organization_tasks_description_length check (description is null or char_length(description) <= 4000),
  constraint organization_tasks_timezone_length check (char_length(timezone) between 1 and 80),
  constraint organization_tasks_link_pair check ((linked_object_type is null) = (linked_object_id is null)),
  constraint organization_tasks_creator_member foreign key (organization_id,creator_id)
    references public.organization_memberships(organization_id,user_id) on delete restrict,
  constraint organization_tasks_assignee_member foreign key (organization_id,assignee_id)
    references public.organization_memberships(organization_id,user_id) on delete restrict
);

create index organization_tasks_org_status_due_idx
  on public.organization_tasks(organization_id,status,due_at asc nulls last,created_at desc);
create index organization_tasks_assignee_status_due_idx
  on public.organization_tasks(assignee_id,status,due_at asc nulls last,created_at desc);
create index organization_tasks_org_created_idx
  on public.organization_tasks(organization_id,created_at desc);

alter table public.organization_tasks enable row level security;
revoke all on public.organization_tasks from anon,authenticated;
grant select on public.organization_tasks to authenticated;

create policy organization_tasks_select_scope on public.organization_tasks
for select to authenticated using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_tasks.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and (
        organization_tasks.creator_id = auth.uid()
        or organization_tasks.assignee_id = auth.uid()
        or m.role in ('owner','admin','manager')
      )
  )
);

alter table public.user_notifications drop constraint if exists user_notifications_notification_type_check;
alter table public.user_notifications add constraint user_notifications_notification_type_check
  check (notification_type in (
    'contract_approval','obligation_reminder','obligation_escalation',
    'task_assigned','task_updated'
  ));

create or replace function public.create_organization_task(
  target_organization_id uuid,
  task_title text,
  task_description text,
  target_assignee_id uuid,
  due_local timestamp without time zone,
  due_timezone text,
  task_priority text default 'normal',
  linked_type text default null,
  linked_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  created_task_id uuid;
  due_instant timestamptz;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = actor_id and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then
    raise exception 'Manager permission required to create tasks' using errcode = '42501';
  end if;
  if task_title is null or char_length(btrim(task_title)) not between 2 and 160 then
    raise exception 'Task title must contain 2 to 160 characters' using errcode = '22023';
  end if;
  if task_description is not null and char_length(task_description) > 4000 then
    raise exception 'Task description is too long' using errcode = '22023';
  end if;
  if task_priority is null or task_priority not in ('low','normal','high','urgent') then
    raise exception 'Invalid task priority' using errcode = '22023';
  end if;
  if due_timezone is null or not exists (select 1 from pg_catalog.pg_timezone_names z where z.name = due_timezone) then
    raise exception 'A valid IANA timezone is required' using errcode = '22023';
  end if;
  if linked_type is not null and linked_type not in ('document','sales_document','contract','obligation','contact') then
    raise exception 'Unsupported linked object type' using errcode = '22023';
  end if;
  if (linked_type is null) <> (linked_id is null) then
    raise exception 'Linked object type and id must be provided together' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = target_assignee_id and m.status = 'active'
  ) then
    raise exception 'Assignee must be an active organization member' using errcode = '42501';
  end if;

  if due_local is not null then
    due_instant := due_local at time zone due_timezone;
    if (due_instant at time zone due_timezone) is distinct from due_local then
      raise exception 'Local due time does not exist in the selected timezone'
        using errcode = '22023';
    end if;
  end if;

  if linked_type = 'document' and not exists (
    select 1 from public.documents d
    where d.id = linked_id and d.organization_id = target_organization_id
      and d.status = 'active' and d.archived_at is null
  ) then
    raise exception 'Linked document must be active in this organization' using errcode = '42501';
  elsif linked_type = 'sales_document' and not exists (
    select 1 from public.sales_documents d
    where d.id = linked_id and d.organization_id = target_organization_id
  ) then
    raise exception 'Linked sales document must belong to this organization' using errcode = '42501';
  elsif linked_type = 'contract' and not exists (
    select 1 from public.contracts c
    where c.id = linked_id and c.organization_id = target_organization_id
  ) then
    raise exception 'Linked contract must belong to this organization' using errcode = '42501';
  elsif linked_type = 'obligation' and not exists (
    select 1 from public.contract_obligations o
    where o.id = linked_id and o.organization_id = target_organization_id
  ) then
    raise exception 'Linked obligation must belong to this organization' using errcode = '42501';
  elsif linked_type = 'contact' and not exists (
    select 1 from public.business_contacts c
    where c.id = linked_id and c.organization_id = target_organization_id
      and c.archived_at is null
  ) then
    raise exception 'Linked contact must be active in this organization' using errcode = '42501';
  end if;

  insert into public.organization_tasks(
    organization_id,title,description,creator_id,assignee_id,due_at,timezone,priority,
    linked_object_type,linked_object_id
  ) values (
    target_organization_id,btrim(task_title),nullif(btrim(task_description),''),
    actor_id,target_assignee_id,due_instant,due_timezone,task_priority,linked_type,linked_id
  ) returning id into created_task_id;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor_id,'task.created','organization_task',created_task_id,
    jsonb_build_object('assignee_id',target_assignee_id,'priority',task_priority,'due_at',due_instant));

  if target_assignee_id <> actor_id then
    insert into public.user_notifications(
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    ) values (
      target_organization_id,target_assignee_id,'task_assigned','Nouvelle tâche attribuée',
      'Une tâche vous a été confiée : ' || btrim(task_title),
      '/app/' || target_organization_id::text || '/tasks',
      'task-assigned:' || created_task_id::text,
      jsonb_build_object('task_id',created_task_id)
    ) on conflict(user_id,dedupe_key) do nothing;
  end if;

  return created_task_id;
end;
$$;

create or replace function public.set_organization_task_status(
  target_task_id uuid,
  next_status text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  task_row public.organization_tasks%rowtype;
  actor_role text;
  event_action text;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if next_status is null or next_status not in ('open','in_progress','blocked','completed','cancelled') then
    raise exception 'Invalid task status' using errcode = '22023';
  end if;
  select t.* into task_row
  from public.organization_tasks t
  where t.id = target_task_id
  for update;
  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  select m.role into actor_role
  from public.organization_memberships m
  where m.organization_id = task_row.organization_id
    and m.user_id = actor_id and m.status = 'active';
  if not found then
    raise exception 'Active organization membership required' using errcode = '42501';
  end if;
  if actor_id not in (task_row.assignee_id,task_row.creator_id)
     and actor_role not in ('owner','admin','manager') then
    raise exception 'Task access denied' using errcode = '42501';
  end if;
  if task_row.status = next_status then return; end if;
  if task_row.status = 'cancelled' then
    raise exception 'Cancelled tasks cannot be reopened' using errcode = '23514';
  end if;
  if task_row.status = 'completed' and next_status <> 'open' then
    raise exception 'A completed task can only be explicitly reopened' using errcode = '23514';
  end if;
  if task_row.status = 'completed' and actor_role not in ('owner','admin','manager') then
    raise exception 'Only a manager can reopen a completed task' using errcode = '42501';
  end if;

  event_action := case
    when task_row.status = 'completed' and next_status = 'open' then 'task.reopened'
    when next_status = 'completed' then 'task.completed'
    when next_status = 'cancelled' then 'task.cancelled'
    else 'task.status_changed'
  end;
  update public.organization_tasks
  set status = next_status,
      completed_at = case when next_status = 'completed' then now() else null end,
      cancelled_at = case when next_status = 'cancelled' then now() else null end,
      updated_at = now()
  where id = target_task_id;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(task_row.organization_id,actor_id,event_action,'organization_task',target_task_id,
    jsonb_build_object('previous_status',task_row.status,'status',next_status));
end;
$$;

create or replace function public.reassign_organization_task(
  target_task_id uuid,
  next_assignee_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  task_row public.organization_tasks%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select t.* into task_row from public.organization_tasks t
  where t.id = target_task_id for update;
  if not found then raise exception 'Task not found' using errcode = 'P0002'; end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = task_row.organization_id
      and m.user_id = actor_id and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then raise exception 'Manager permission required' using errcode = '42501'; end if;
  if task_row.status in ('completed','cancelled') then
    raise exception 'Terminal tasks cannot be reassigned' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = task_row.organization_id
      and m.user_id = next_assignee_id and m.status = 'active'
  ) then raise exception 'Assignee must be an active organization member' using errcode = '42501'; end if;
  if task_row.assignee_id = next_assignee_id then return; end if;
  update public.organization_tasks set assignee_id = next_assignee_id, updated_at = now()
  where id = target_task_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(task_row.organization_id,actor_id,'task.reassigned','organization_task',target_task_id,
    jsonb_build_object('previous_assignee_id',task_row.assignee_id,'assignee_id',next_assignee_id));
  insert into public.user_notifications(
    organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
  ) values (
    task_row.organization_id,next_assignee_id,'task_assigned','Tâche réattribuée',
    'Une tâche vous a été attribuée : ' || task_row.title,
    '/app/' || task_row.organization_id::text || '/tasks',
    'task-reassigned:' || target_task_id::text || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'),
    jsonb_build_object('task_id',target_task_id)
  ) on conflict(user_id,dedupe_key) do nothing;
end;
$$;

revoke all on function public.create_organization_task(uuid,text,text,uuid,timestamp without time zone,text,text,text,uuid) from public,anon;
revoke all on function public.set_organization_task_status(uuid,text) from public,anon;
revoke all on function public.reassign_organization_task(uuid,uuid) from public,anon;
grant execute on function public.create_organization_task(uuid,text,text,uuid,timestamp without time zone,text,text,text,uuid) to authenticated;
grant execute on function public.set_organization_task_status(uuid,text) to authenticated;
grant execute on function public.reassign_organization_task(uuid,uuid) to authenticated;
