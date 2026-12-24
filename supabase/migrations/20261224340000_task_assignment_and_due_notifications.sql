alter table public.user_notifications drop constraint if exists user_notifications_notification_type_check;
alter table public.user_notifications add constraint user_notifications_notification_type_check
check (notification_type = any (array['contract_approval','obligation_reminder','obligation_escalation','automation','task_assigned','task_reminder','task_overdue']::text[]));

create or replace function public.notify_organization_task_assignment()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare actor_id uuid := coalesce(auth.uid(),new.updated_by,new.created_by);
begin
  if new.assigned_to is null or new.assigned_to = actor_id then return new; end if;
  if tg_op = 'UPDATE' and old.assigned_to is not distinct from new.assigned_to then return new; end if;
  insert into public.user_notifications(organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata)
  values(new.organization_id,new.assigned_to,'task_assigned','Une tâche vous a été affectée',
    '« ' || left(new.title,180) || ' »' || case when new.due_at is null then '.' else ' — échéance : ' || to_char((new.due_at at time zone 'UTC')::date,'DD/MM/YYYY') || '.' end,
    '/app/' || new.organization_id::text || '/tasks',
    'task-assigned:' || new.id::text || ':' || new.assigned_to::text || ':' || extract(epoch from new.updated_at)::bigint::text,
    jsonb_build_object('task_id',new.id,'assigned_by',actor_id))
  on conflict(user_id,dedupe_key) do nothing;
  return new;
end $$;
revoke all on function public.notify_organization_task_assignment() from public,anon,authenticated;
drop trigger if exists organization_tasks_notify_assignee on public.organization_tasks;
create trigger organization_tasks_notify_assignee after insert or update of assigned_to
on public.organization_tasks for each row execute function public.notify_organization_task_assignment();

create or replace function public.process_organization_task_reminders(target_today date default null)
returns jsonb language plpgsql security definer set search_path = pg_catalog,public as $$
declare item record; recipient record; local_today date; due_day date; days_until_due integer;
  kind text; heading text; message text; inserted_count integer; total_inserted integer := 0; processed integer := 0;
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode='42501';
  end if;
  for item in
    select t.id,t.organization_id,t.title,t.due_at,t.assigned_to,t.created_by,o.timezone
    from public.organization_tasks t join public.organizations o on o.id=t.organization_id
    where t.status in ('open','in_progress') and t.due_at is not null
      and t.due_at >= now()-interval '9 days' and t.due_at <= now()+interval '5 days'
    order by t.due_at,t.id
  loop
    local_today := coalesce(target_today,(now() at time zone coalesce(nullif(item.timezone,''),'UTC'))::date);
    due_day := (item.due_at at time zone coalesce(nullif(item.timezone,''),'UTC'))::date;
    days_until_due := due_day-local_today;
    kind := case when days_until_due=3 then 'due_3d' when days_until_due=0 then 'due_today'
      when days_until_due=-1 then 'overdue_1d' when days_until_due=-7 then 'overdue_7d' else null end;
    if kind is null then continue; end if;
    processed := processed+1;
    heading := case kind when 'due_3d' then 'Tâche à échéance dans 3 jours'
      when 'due_today' then 'Tâche à terminer aujourd’hui' when 'overdue_1d' then 'Tâche en retard'
      else 'Tâche en retard depuis 7 jours' end;
    message := '« ' || left(item.title,180) || ' » — échéance ' || to_char(due_day,'DD/MM/YYYY') || '.';
    for recipient in
      select distinct m.user_id from (
        select coalesce(item.assigned_to,item.created_by) user_id
        union select m2.user_id from public.organization_memberships m2
          where m2.organization_id=item.organization_id and m2.status='active'
            and m2.role in ('owner','admin') and kind='overdue_7d'
      ) candidates join public.organization_memberships m
        on m.organization_id=item.organization_id and m.user_id=candidates.user_id and m.status='active'
      where candidates.user_id is not null
    loop
      insert into public.user_notifications(organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata)
      values(item.organization_id,recipient.user_id,
        case when kind in ('overdue_1d','overdue_7d') then 'task_overdue' else 'task_reminder' end,
        heading,message,'/app/' || item.organization_id::text || '/tasks',
        'task-reminder:' || item.id::text || ':' || item.due_at::text || ':' || kind,
        jsonb_build_object('task_id',item.id,'due_at',item.due_at,'due_date',due_day,'days_until_due',days_until_due,'reminder_kind',kind))
      on conflict(user_id,dedupe_key) do nothing;
      get diagnostics inserted_count = row_count; total_inserted := total_inserted+inserted_count;
    end loop;
  end loop;
  return jsonb_build_object('notifications_created',total_inserted,'tasks_processed',processed);
end $$;
revoke all on function public.process_organization_task_reminders(date) from public,anon,authenticated;
grant execute on function public.process_organization_task_reminders(date) to service_role;
