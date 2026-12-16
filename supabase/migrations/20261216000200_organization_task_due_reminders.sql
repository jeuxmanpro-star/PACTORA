-- Idempotent due-soon and overdue reminders for organization tasks.
-- Delivery is in-app only; external channels remain a separate provider workflow.

alter table public.user_notifications
  drop constraint if exists user_notifications_notification_type_check;
alter table public.user_notifications
  add constraint user_notifications_notification_type_check
  check (notification_type in (
    'contract_approval','obligation_reminder','obligation_escalation',
    'task_assigned','task_updated','task_due_soon','task_overdue'
  ));

create or replace function public.process_organization_task_reminders(
  target_now timestamptz default now(),
  batch_limit integer default 500
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  inserted_count integer;
  due_soon_created integer := 0;
  overdue_created integer := 0;
  due_soon_processed integer := 0;
  overdue_processed integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to process organization task reminders'
      using errcode = '42501';
  end if;
  target_now := coalesce(target_now, statement_timestamp());
  if batch_limit is null or batch_limit < 1 or batch_limit > 1000 then
    raise exception 'Invalid reminder processing window or batch size'
      using errcode = '22023';
  end if;

  -- A task receives one due-soon reminder in the 24-hour window before its deadline.
  for item in
    select t.id,t.organization_id,t.assignee_id,t.title,t.due_at,t.timezone
    from public.organization_tasks t
    join public.organization_memberships m
      on m.organization_id = t.organization_id
     and m.user_id = t.assignee_id and m.status = 'active'
    where t.status in ('open','in_progress','blocked')
      and t.due_at > target_now
      and t.due_at <= target_now + interval '24 hours'
      and not exists (
        select 1 from public.user_notifications n
        where n.user_id = t.assignee_id
          and n.dedupe_key = 'task-due-soon:' || t.id::text || ':' || extract(epoch from t.due_at)::bigint::text
      )
    order by t.due_at,t.id
    limit batch_limit
  loop
    due_soon_processed := due_soon_processed + 1;
    insert into public.user_notifications(
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    ) values (
      item.organization_id,item.assignee_id,'task_due_soon','Échéance de tâche proche',
      'La tâche « ' || item.title || ' » arrive à échéance le '
        || to_char(item.due_at at time zone item.timezone,'DD/MM/YYYY à HH24:MI') || '.',
      '/app/' || item.organization_id::text || '/tasks',
      'task-due-soon:' || item.id::text || ':' || extract(epoch from item.due_at)::bigint::text,
      jsonb_build_object('task_id',item.id,'due_at',item.due_at,'reminder_kind','due_soon')
    ) on conflict (user_id,dedupe_key) do nothing;
    get diagnostics inserted_count = row_count;
    due_soon_created := due_soon_created + inserted_count;
  end loop;

  -- Overdue reminders repeat at most once per local calendar day for the current assignee.
  for item in
    select t.id,t.organization_id,t.assignee_id,t.title,t.due_at,t.timezone
    from public.organization_tasks t
    join public.organization_memberships m
      on m.organization_id = t.organization_id
     and m.user_id = t.assignee_id and m.status = 'active'
    where t.status in ('open','in_progress','blocked')
      and t.due_at <= target_now
      and not exists (
        select 1 from public.user_notifications n
        where n.user_id = t.assignee_id
          and n.dedupe_key = 'task-overdue:' || t.id::text || ':' ||
            to_char(target_now at time zone t.timezone,'YYYY-MM-DD')
      )
    order by t.due_at,t.id
    limit batch_limit
  loop
    overdue_processed := overdue_processed + 1;
    insert into public.user_notifications(
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    ) values (
      item.organization_id,item.assignee_id,'task_overdue','Tâche en retard',
      'La tâche « ' || item.title || ' » aurait dû être terminée le '
        || to_char(item.due_at at time zone item.timezone,'DD/MM/YYYY à HH24:MI') || '.',
      '/app/' || item.organization_id::text || '/tasks',
      'task-overdue:' || item.id::text || ':' ||
        to_char(target_now at time zone item.timezone,'YYYY-MM-DD'),
      jsonb_build_object('task_id',item.id,'due_at',item.due_at,'reminder_kind','overdue')
    ) on conflict (user_id,dedupe_key) do nothing;
    get diagnostics inserted_count = row_count;
    overdue_created := overdue_created + inserted_count;
  end loop;

  return jsonb_build_object(
    'due_soon_processed',due_soon_processed,
    'due_soon_created',due_soon_created,
    'overdue_processed',overdue_processed,
    'overdue_created',overdue_created
  );
end;
$$;

revoke all on function public.process_organization_task_reminders(timestamptz,integer)
  from public,anon,authenticated;
grant execute on function public.process_organization_task_reminders(timestamptz,integer)
  to service_role;

-- Tasks created with a deadline inside the next 24 hours are notified immediately.
-- This complements the daily scheduler on Vercel Hobby deployments.
create or replace function public.notify_organization_task_due_soon()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.due_at is not null
     and new.due_at > now()
     and new.due_at <= now() + interval '24 hours'
     and exists (
       select 1 from public.organization_memberships m
       where m.organization_id = new.organization_id
         and m.user_id = new.assignee_id and m.status = 'active'
     ) then
    insert into public.user_notifications(
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    ) values (
      new.organization_id,new.assignee_id,'task_due_soon','Échéance de tâche proche',
      'La tâche « ' || new.title || ' » arrive à échéance le '
        || to_char(new.due_at at time zone new.timezone,'DD/MM/YYYY à HH24:MI') || '.',
      '/app/' || new.organization_id::text || '/tasks',
      'task-due-soon:' || new.id::text || ':' || extract(epoch from new.due_at)::bigint::text,
      jsonb_build_object('task_id',new.id,'due_at',new.due_at,'reminder_kind','due_soon')
    ) on conflict (user_id,dedupe_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_organization_task_due_soon() from public,anon,authenticated;
create trigger organization_task_due_soon_notification
after insert on public.organization_tasks
for each row execute function public.notify_organization_task_due_soon();
