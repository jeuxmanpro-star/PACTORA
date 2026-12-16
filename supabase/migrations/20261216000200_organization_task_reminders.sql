-- Organization task reminders are tenant-scoped and delivered in-app only.
-- The service-role processor is idempotent and skips tasks that are no longer active.

alter table public.organization_tasks
  add constraint organization_tasks_id_organization_unique unique (id, organization_id);

create table public.organization_task_reminders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  task_id uuid not null,
  recipient_user_id uuid not null,
  due_at timestamptz not null,
  checkpoint text not null check (checkpoint in (
    'due_1d','due_today','overdue_1d','overdue_7d','overdue_30d'
  )),
  created_at timestamptz not null default now(),
  unique (task_id, recipient_user_id, due_at, checkpoint),
  constraint organization_task_reminders_task_tenant_fk
    foreign key (task_id, organization_id)
    references public.organization_tasks(id, organization_id) on delete restrict,
  constraint organization_task_reminders_recipient_member_fk
    foreign key (organization_id, recipient_user_id)
    references public.organization_memberships(organization_id, user_id) on delete restrict
);

create index organization_task_reminders_recipient_created_idx
  on public.organization_task_reminders(recipient_user_id, created_at desc);
create index organization_task_reminders_org_created_idx
  on public.organization_task_reminders(organization_id, created_at desc);

alter table public.organization_task_reminders enable row level security;
revoke all on public.organization_task_reminders from anon, authenticated;
grant select on public.organization_task_reminders to authenticated;

create policy organization_task_reminders_recipient_read
on public.organization_task_reminders
for select to authenticated
using (
  recipient_user_id = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_task_reminders.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);

create or replace function public.process_organization_task_reminders(
  target_today date default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  today_value date;
  days_until_due integer;
  checkpoint_name text;
  reminder_title text;
  reminder_body text;
  created_count integer := 0;
  processed_count integer := 0;
  inserted_count integer;
  reminder_key text;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to process organization task reminders'
      using errcode = '42501';
  end if;

  -- Lock each task while deciding whether a checkpoint is still eligible.
  -- SKIP LOCKED makes overlapping cron invocations safe.
  for item in
    select t.id, t.organization_id, t.assignee_id, t.title, t.due_at, t.timezone
    from public.organization_tasks t
    join public.organization_memberships m
      on m.organization_id = t.organization_id
      and m.user_id = t.assignee_id
      and m.status = 'active'
    where t.due_at is not null
      and t.status not in ('completed','cancelled')
    order by t.due_at, t.id
    for update of t skip locked
  loop
    today_value := coalesce(target_today, (now() at time zone item.timezone)::date);
    days_until_due := (item.due_at at time zone item.timezone)::date - today_value;
    checkpoint_name := case
      when days_until_due between 1 and 2 then 'due_1d'
      when days_until_due = 0 then 'due_today'
      when days_until_due between -2 and -1 then 'overdue_1d'
      when days_until_due between -8 and -7 then 'overdue_7d'
      when days_until_due between -31 and -30 then 'overdue_30d'
      else null
    end;
    if checkpoint_name is null then
      continue;
    end if;
    processed_count := processed_count + 1;

    reminder_title := case checkpoint_name
      when 'due_1d' then 'Une tâche approche de son échéance'
      when 'due_today' then 'Une tâche arrive à échéance aujourd’hui'
      when 'overdue_1d' then 'Une tâche est en retard'
      when 'overdue_7d' then 'Une tâche présente un retard prolongé'
      when 'overdue_30d' then 'Une tâche présente un retard important'
    end;
    reminder_body := '« ' || item.title || ' » — échéance le '
      || to_char((item.due_at at time zone item.timezone)::date, 'DD/MM/YYYY')
      || '. Consultez votre centre de tâches.';
    reminder_key := 'task-reminder:' || item.id::text || ':'
      || to_char(item.due_at at time zone 'UTC', 'YYYYMMDDHH24MISSUS')
      || ':' || checkpoint_name;

    insert into public.organization_task_reminders(
      organization_id, task_id, recipient_user_id, due_at, checkpoint
    ) values (
      item.organization_id, item.id, item.assignee_id, item.due_at, checkpoint_name
    )
    on conflict (task_id, recipient_user_id, due_at, checkpoint) do nothing;
    get diagnostics inserted_count = row_count;

    if inserted_count > 0 then
      insert into public.user_notifications(
        organization_id, user_id, notification_type, title, body, href, dedupe_key, metadata
      ) values (
        item.organization_id,
        item.assignee_id,
        'task_updated',
        reminder_title,
        reminder_body,
        '/app/' || item.organization_id::text || '/tasks',
        reminder_key,
        jsonb_build_object(
          'task_id', item.id,
          'reminder_checkpoint', checkpoint_name,
          'due_at', item.due_at
        )
      )
      on conflict (user_id, dedupe_key) do nothing;
      created_count := created_count + 1;
    end if;
  end loop;

  return jsonb_build_object(
    'reminders_created', created_count,
    'tasks_checked', processed_count,
    'processed_on', coalesce(target_today, (now() at time zone 'UTC')::date)
  );
end;
$$;

revoke all on function public.process_organization_task_reminders(date)
from public, anon, authenticated;
grant execute on function public.process_organization_task_reminders(date)
to service_role;
