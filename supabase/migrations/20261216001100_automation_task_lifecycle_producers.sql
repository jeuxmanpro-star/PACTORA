-- Task lifecycle producers: emit only committed state transitions into the transactional outbox.
-- Titles, descriptions and member identifiers are deliberately excluded from event payloads.

insert into public.automation_event_catalog(event_type,description) values
  ('task.assigned','An organization task was assigned or reassigned'),
  ('task.status_changed','An organization task status changed'),
  ('task.completed','An organization task was completed'),
  ('task.reopened','A completed organization task was reopened'),
  ('task.cancelled','An organization task was cancelled')
on conflict(event_type) do update set enabled=true,description=excluded.description;

create or replace function public.emit_organization_task_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  emitted_type text;
  safe_payload jsonb;
begin
  if tg_op = 'INSERT' then
    -- Automation-created tasks are outputs of an automation execution. Do not
    -- re-emit task.assigned for those inserts, which could recursively fan out.
    if new.source_type = 'automation' then
      return new;
    end if;
    perform public.enqueue_automation_event(
      new.organization_id,'task.assigned','organization_task',new.id,
      jsonb_build_object(
        'priority',new.priority,
        'due_at',new.due_at,
        'source_type',new.source_type,
        'assignment_changed',true
      ),
      auth.uid(),null,null
    );
    return new;
  end if;

  if new.assignee_id is distinct from old.assignee_id then
    perform public.enqueue_automation_event(
      new.organization_id,'task.assigned','organization_task',new.id,
      jsonb_build_object(
        'priority',new.priority,
        'due_at',new.due_at,
        'source_type',new.source_type,
        'assignment_changed',true
      ),
      auth.uid(),null,null
    );
  end if;

  if new.status is distinct from old.status then
    emitted_type := case
      when new.status='completed' then 'task.completed'
      when old.status='completed' and new.status='open' then 'task.reopened'
      when new.status='cancelled' then 'task.cancelled'
      else 'task.status_changed'
    end;
    safe_payload := jsonb_build_object(
      'previous_status',old.status,
      'status',new.status,
      'priority',new.priority,
      'due_at',new.due_at
    );
    perform public.enqueue_automation_event(
      new.organization_id,emitted_type,'organization_task',new.id,
      safe_payload,auth.uid(),null,null
    );
  end if;
  return new;
end;
$$;

revoke all on function public.emit_organization_task_automation_event() from public,anon,authenticated,service_role;
create trigger organization_tasks_automation_event
after insert or update of assignee_id,status on public.organization_tasks
for each row execute function public.emit_organization_task_automation_event();
