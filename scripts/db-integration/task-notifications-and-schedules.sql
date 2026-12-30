\set ON_ERROR_STOP on

begin;
select set_config('request.jwt.claims','{"role":"service_role"}',true);

do $$
declare
  v_org uuid;
  v_owner uuid;
  v_timezone text;
  v_task uuid;
  v_parent_task uuid;
  v_child_task uuid;
  v_cycle_rejected boolean := false;
  v_unassigned_task uuid;
  v_comment uuid;
  v_due timestamptz := now() + interval '3 days';
  v_count integer;
  v_first jsonb;
  v_second jsonb;
  v_daily uuid := gen_random_uuid();
  v_weekly uuid := gen_random_uuid();
  v_monthly uuid := gen_random_uuid();
  v_daily_now timestamptz;
  v_weekly_now timestamptz;
  v_monthly_now timestamptz;
begin
  select o.id,m.user_id,
    case when exists(select 1 from pg_timezone_names z where z.name=o.timezone)
      then o.timezone else 'UTC' end
    into v_org,v_owner,v_timezone
  from public.organizations o
  join public.organization_memberships m on m.organization_id=o.id
  where m.status='active' and m.role='owner'
  order by o.created_at
  limit 1;
  if v_org is null or v_owner is null then
    raise exception 'Task/schedule integration test requires an owner organization fixture';
  end if;

  insert into public.organization_tasks(
    organization_id,title,priority,status,due_at,assigned_to,created_by,updated_by
  ) values (
    v_org,'Task notification integration fixture','normal','open',v_due,v_owner,null,null
  ) returning id into v_task;

  select count(*) into v_count from public.user_notifications
  where user_id=v_owner and notification_type='task_assigned'
    and metadata->>'task_id'=v_task::text;
  if v_count <> 1 then raise exception 'Task assignment notification failed: %',v_count; end if;

  insert into public.organization_task_comments(organization_id,task_id,author_user_id,body)
  values(v_org,v_task,v_owner,'Task comment integration fixture')
  returning id into v_comment;
  select count(*) into v_count from public.organization_task_comments
  where id=v_comment and organization_id=v_org and task_id=v_task and author_user_id=v_owner
    and body='Task comment integration fixture';
  if v_count <> 1 then raise exception 'Task comment persistence failed: %',v_count; end if;
  select count(*) into v_count from public.audit_logs
  where organization_id=v_org and action='task.comment_added' and entity_id=v_task
    and metadata->>'comment_id'=v_comment::text;
  if v_count <> 1 then raise exception 'Task comment audit event missing: %',v_count; end if;

  -- Parent/child task hierarchy persists and rejects circular references.
  insert into public.organization_tasks(
    organization_id,title,priority,status,created_by,updated_by
  ) values (v_org,'Hierarchy parent fixture','normal','open',v_owner,v_owner)
  returning id into v_parent_task;

  insert into public.organization_tasks(
    organization_id,title,priority,status,parent_task_id,created_by,updated_by
  ) values (v_org,'Hierarchy child fixture','normal','open',v_parent_task,v_owner,v_owner)
  returning id into v_child_task;

  select count(*) into v_count from public.organization_tasks
  where id=v_child_task and organization_id=v_org and parent_task_id=v_parent_task;
  if v_count <> 1 then raise exception 'Task parent/child relationship failed: %',v_count; end if;

  begin
    update public.organization_tasks set parent_task_id=v_child_task where id=v_parent_task;
  exception when check_violation then
    v_cycle_rejected := true;
  end;
  if not v_cycle_rejected then raise exception 'Task hierarchy cycle was not rejected'; end if;

  v_first := public.process_organization_task_reminders((v_due at time zone v_timezone)::date - 3);
  v_second := public.process_organization_task_reminders((v_due at time zone v_timezone)::date - 3);
  select count(*) into v_count from public.user_notifications
  where user_id=v_owner and notification_type='task_reminder'
    and metadata->>'task_id'=v_task::text;
  if v_count <> 1 or (v_first->>'notifications_created')::int <> 1
    or (v_second->>'notifications_created')::int <> 0 then
    raise exception 'Task reminder idempotency failed: count %, first %, second %',v_count,v_first,v_second;
  end if;

  -- Unassigned automated tasks have no creator or assignee; notify active owners/admins.
  insert into public.organization_tasks(
    organization_id,title,priority,status,due_at,assigned_to,created_by,updated_by
  ) values (
    v_org,'Unassigned task reminder integration fixture','normal','open',v_due,null,null,null
  ) returning id into v_unassigned_task;
  v_first := public.process_organization_task_reminders((v_due at time zone v_timezone)::date - 3);
  select count(*) into v_count from public.user_notifications
  where user_id=v_owner and notification_type='task_reminder'
    and metadata->>'task_id'=v_unassigned_task::text;
  if v_count <> 1 or (v_first->>'notifications_created')::int <> 1 then
    raise exception 'Unassigned task reminder did not reach organization owner: count %, result %',v_count,v_first;
  end if;
  v_second := public.process_organization_task_reminders((v_due at time zone v_timezone)::date - 3);
  select count(*) into v_count from public.user_notifications
  where user_id=v_owner and notification_type='task_reminder'
    and metadata->>'task_id'=v_unassigned_task::text;
  if v_count <> 1 or (v_second->>'notifications_created')::int <> 0 then
    raise exception 'Unassigned task reminder idempotency failed: count %, result %',v_count,v_second;
  end if;

  v_daily_now := ((date_trunc('day',now() at time zone v_timezone)+interval '12 hours') at time zone v_timezone);
  -- The claim function processes every schedule due at the supplied instant.
  -- Use distinct future periods so the daily assertion cannot pre-claim weekly/monthly fixtures.
  v_weekly_now := ((date_trunc('week',now() at time zone v_timezone)+interval '7 days'+interval '12 hours') at time zone v_timezone);
  if extract(isodow from v_weekly_now at time zone v_timezone) <> 1 then
    raise exception 'Weekly schedule fixture must resolve to Monday in %: %',v_timezone,v_weekly_now;
  end if;
  v_monthly_now := ((date_trunc('month',now() at time zone v_timezone)+interval '2 months'+interval '12 hours') at time zone v_timezone);

  insert into public.organization_workflows(id,organization_id,name,workflow_data,created_by,updated_by,is_enabled)
  values
  (v_daily,v_org,'TEST daily schedule '||v_daily::text,
   '{"name":"Daily test","layoutDirection":"DOWN","nodes":[{"id":"daily-trigger","type":"pactora-schedule","data":{"schedule":"daily"}}],"edges":[],"globalVariables":{}}',
   v_owner,v_owner,true),
  (v_weekly,v_org,'TEST weekly schedule '||v_weekly::text,
   '{"name":"Weekly test","layoutDirection":"DOWN","nodes":[{"id":"weekly-trigger","type":"pactora-schedule","data":{"schedule":"weekly"}}],"edges":[],"globalVariables":{}}',
   v_owner,v_owner,true),
  (v_monthly,v_org,'TEST monthly schedule '||v_monthly::text,
   '{"name":"Monthly test","layoutDirection":"DOWN","nodes":[{"id":"monthly-trigger","type":"pactora-schedule","data":{"schedule":"monthly"}}],"edges":[],"globalVariables":{}}',
   v_owner,v_owner,true);

  select count(*) into v_count from public.claim_due_organization_workflows(v_daily_now) r
    where r.schedule_type='daily' and r.workflow_id=v_daily;
  if v_count <> 1 then raise exception 'Daily workflow schedule claim failed: %',v_count; end if;
  select count(*) into v_count from public.claim_due_organization_workflows(v_daily_now) r
    where r.workflow_id=v_daily;
  if v_count <> 0 then raise exception 'Daily workflow schedule was not deduplicated: %',v_count; end if;

  select count(*) into v_count from public.claim_due_organization_workflows(v_weekly_now) r
    where r.schedule_type='weekly' and r.workflow_id=v_weekly;
  if v_count <> 1 then raise exception 'Weekly workflow schedule claim failed: %',v_count; end if;

  select count(*) into v_count from public.claim_due_organization_workflows(v_monthly_now) r
    where r.schedule_type='monthly' and r.workflow_id=v_monthly;
  if v_count <> 1 then raise exception 'Monthly workflow schedule claim failed: %',v_count; end if;
end $$;

rollback;
