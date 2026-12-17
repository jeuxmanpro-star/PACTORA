-- Scheduled task deadline events. Marker keys include the exact due_at instant,
-- so rescheduling a task creates a fresh reminder window without duplicating old events.

insert into public.automation_event_catalog(event_type,description) values
  ('task.due_soon','An organization task is due within seven days'),
  ('task.overdue','An organization task has passed its due time')
on conflict(event_type) do update set enabled=true,description=excluded.description;

create table public.automation_task_deadline_event_markers (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.organization_tasks(id) on delete cascade,
  event_type text not null check (event_type in ('task.due_soon','task.overdue')),
  due_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (organization_id,task_id,event_type,due_at)
);

create index automation_task_deadline_markers_task_idx
  on public.automation_task_deadline_event_markers(task_id,due_at desc);

alter table public.automation_task_deadline_event_markers enable row level security;
revoke all on public.automation_task_deadline_event_markers from public,anon,authenticated;

create or replace function public.process_automation_task_deadline_events(target_limit integer default 500)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  emitted_type text;
  inserted_count integer;
  scanned_count integer := 0;
  emitted_count integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to process task deadline events'
      using errcode = '42501';
  end if;
  if target_limit is null or target_limit < 1 or target_limit > 5000 then
    raise exception 'Invalid task deadline event batch size' using errcode = '22023';
  end if;

  for item in
    select t.id,t.organization_id,t.status,t.priority,t.due_at,t.timezone
    from public.organization_tasks t
    where t.status in ('open','in_progress','blocked')
      and t.due_at is not null
      and t.due_at <= now() + interval '7 days'
      and not exists (
        select 1 from public.automation_task_deadline_event_markers marker
        where marker.organization_id=t.organization_id
          and marker.task_id=t.id
          and marker.due_at=t.due_at
          and marker.event_type=case
            when t.due_at > now() then 'task.due_soon'
            else 'task.overdue'
          end
      )
    order by t.due_at,t.id
    limit target_limit
    for update of t skip locked
  loop
    scanned_count := scanned_count + 1;
    emitted_type := case
      when item.due_at > now() then 'task.due_soon'
      else 'task.overdue'
    end;

    insert into public.automation_task_deadline_event_markers(
      organization_id,task_id,event_type,due_at
    ) values (
      item.organization_id,item.id,emitted_type,item.due_at
    ) on conflict do nothing;
    get diagnostics inserted_count = row_count;
    if inserted_count = 0 then continue; end if;

    perform public.enqueue_automation_event(
      item.organization_id,emitted_type,'organization_task',item.id,
      jsonb_build_object(
        'status',item.status,
        'priority',item.priority,
        'due_at',item.due_at,
        'timezone',item.timezone
      ),
      null,null,null
    );
    emitted_count := emitted_count + 1;
  end loop;

  return jsonb_build_object(
    'tasks_scanned',scanned_count,
    'automation_events_created',emitted_count
  );
end;
$$;

revoke all on function public.process_automation_task_deadline_events(integer)
from public,anon,authenticated;
grant execute on function public.process_automation_task_deadline_events(integer)
to service_role;
