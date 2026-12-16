-- PACTORA automation condition evaluator and first safe action runner.
-- All execution is service-role-only; actions remain tenant-scoped and idempotent.

alter table public.user_notifications
  drop constraint if exists user_notifications_notification_type_check;
alter table public.user_notifications
  add constraint user_notifications_notification_type_check
  check (notification_type in (
    'contract_approval','obligation_reminder','obligation_escalation',
    'task_assigned','task_updated','automation_notice'
  ));

create or replace function public.evaluate_automation_condition(
  condition_node jsonb,
  event_row public.automation_event_outbox,
  depth integer default 0
)
returns boolean
language plpgsql
immutable
set search_path = pg_catalog, public
as $$
declare
  operation text;
  child jsonb;
  field_name text;
  comparison text;
  expected_value jsonb;
  actual_value text;
  expected_text text;
  actual_numeric numeric;
  expected_numeric numeric;
  result_value boolean;
  child_count integer;
begin
  if depth > 5 or condition_node is null or jsonb_typeof(condition_node) <> 'object' then
    raise exception 'Invalid automation condition tree' using errcode = '22023';
  end if;

  operation := condition_node ->> 'op';
  if operation in ('and','or','not') then
    if jsonb_typeof(condition_node -> 'children') <> 'array' then
      raise exception 'Condition group requires a children array' using errcode = '22023';
    end if;
    child_count := jsonb_array_length(condition_node -> 'children');
    if child_count > 10 or (operation = 'not' and child_count <> 1) then
      raise exception 'Invalid condition group size' using errcode = '22023';
    end if;
    if operation = 'and' then
      result_value := true;
      for child in select value from jsonb_array_elements(condition_node -> 'children') loop
        if not public.evaluate_automation_condition(child,event_row,depth + 1) then
          return false;
        end if;
      end loop;
      return result_value;
    elsif operation = 'or' then
      for child in select value from jsonb_array_elements(condition_node -> 'children') loop
        if public.evaluate_automation_condition(child,event_row,depth + 1) then
          return true;
        end if;
      end loop;
      return false;
    else
      select value into child from jsonb_array_elements(condition_node -> 'children') limit 1;
      return not public.evaluate_automation_condition(child,event_row,depth + 1);
    end if;
  end if;

  field_name := condition_node ->> 'field';
  comparison := condition_node ->> 'operator';
  expected_value := condition_node -> 'value';

  if field_name is null or comparison is null or expected_value is null then
    raise exception 'Condition leaf requires field, operator and value' using errcode = '22023';
  end if;

  actual_value := case
    when field_name = 'event_type' then event_row.event_type
    when field_name = 'subject_type' then event_row.subject_type
    when field_name = 'subject_id' then event_row.subject_id::text
    when field_name like 'payload.%'
      and substring(field_name from 9) ~ '^[a-z][a-z0-9_]{0,63}$'
      then event_row.payload ->> substring(field_name from 9)
    else null
  end;

  if actual_value is null then
    if comparison = 'exists' then return false; end if;
    if comparison = 'not_exists' then return true; end if;
    return false;
  end if;
  if comparison = 'exists' then return true; end if;
  if comparison = 'not_exists' then return false; end if;

  expected_text := case
    when jsonb_typeof(expected_value) = 'string' then expected_value #>> '{}'
    when jsonb_typeof(expected_value) in ('number','boolean') then expected_value::text
    else null
  end;
  if expected_text is null then
    raise exception 'Condition values must be scalar' using errcode = '22023';
  end if;

  if comparison in ('eq','neq','contains') then
    if comparison = 'eq' then return actual_value = expected_text; end if;
    if comparison = 'neq' then return actual_value <> expected_text; end if;
    return position(lower(expected_text) in lower(actual_value)) > 0;
  elsif comparison in ('gt','gte','lt','lte') then
    begin
      actual_numeric := actual_value::numeric;
      expected_numeric := expected_text::numeric;
    exception when others then
      return false;
    end;
    return case comparison
      when 'gt' then actual_numeric > expected_numeric
      when 'gte' then actual_numeric >= expected_numeric
      when 'lt' then actual_numeric < expected_numeric
      else actual_numeric <= expected_numeric
    end;
  end if;

  raise exception 'Unsupported automation condition operator' using errcode = '22023';
end;
$$;

revoke all on function public.evaluate_automation_condition(jsonb,public.automation_event_outbox,integer)
from public, anon, authenticated;

create or replace function public.execute_automation_actions(batch_limit integer default 25)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  execution_row record;
  action_row record;
  event_row public.automation_event_outbox%rowtype;
  owner_user uuid;
  target_user uuid;
  task_id uuid;
  success_count integer;
  failed_count integer;
  skipped_count integer;
  approval_waiting boolean;
  condition_matches boolean;
  processed_count integer := 0;
  succeeded_count integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if batch_limit is null or batch_limit < 1 or batch_limit > 100 then
    raise exception 'Batch limit must be between 1 and 100' using errcode = '22023';
  end if;

  for execution_row in
    select e.id,e.organization_id,e.rule_id,e.rule_version_id,e.event_id
    from public.automation_executions e
    where e.state = 'queued'
    order by e.created_at,e.id
    limit batch_limit
    for update skip locked
  loop
    processed_count := processed_count + 1;
    update public.automation_executions
    set state = 'evaluating',started_at = coalesce(started_at,now())
    where id = execution_row.id;

    select * into event_row from public.automation_event_outbox
    where id = execution_row.event_id
      and organization_id = execution_row.organization_id;
    select r.owner_id into owner_user
    from public.automation_rules r
    where r.id = execution_row.rule_id
      and r.organization_id = execution_row.organization_id;

    if not found then
      update public.automation_executions
      set state = 'failed',finished_at = now(),failure_code = 'automation_source_missing'
      where id = execution_row.id;
      continue;
    end if;

    begin
      condition_matches := public.evaluate_automation_condition(
        (select v.condition_tree from public.automation_rule_versions v
         where v.id = execution_row.rule_version_id
           and v.organization_id = execution_row.organization_id),
        event_row,0
      );
    exception when others then
      update public.automation_execution_actions
      set state = 'skipped',finished_at = now()
      where execution_id = execution_row.id and state = 'pending';
      update public.automation_executions
      set state = 'failed',finished_at = now(),failure_code = 'automation_condition_invalid'
      where id = execution_row.id;
      continue;
    end;

    if not condition_matches then
      update public.automation_execution_actions
      set state = 'skipped',finished_at = now()
      where execution_id = execution_row.id and state = 'pending';
      update public.automation_executions
      set state = 'succeeded',finished_at = now()
      where id = execution_row.id;
      succeeded_count := succeeded_count + 1;
      continue;
    end if;

    success_count := 0;
    failed_count := 0;
    skipped_count := 0;
    approval_waiting := false;

    for action_row in
      select a.* from public.automation_execution_actions a
      where a.execution_id = execution_row.id and a.state = 'pending'
      order by a.ordinal
      for update
    loop
      begin
        if action_row.action_type = 'create_task' then
          target_user := coalesce(nullif(action_row.action_config ->> 'assignee_id','')::uuid,owner_user);
          if not exists (
            select 1 from public.organization_memberships m
            where m.organization_id = execution_row.organization_id
              and m.user_id = target_user and m.status = 'active'
          ) then
            raise exception 'Automation task assignee is not an active tenant member'
              using errcode = '42501';
          end if;
          if char_length(btrim(coalesce(action_row.action_config ->> 'title',''))) not between 2 and 160 then
            raise exception 'Automation task title must contain 2 to 160 characters'
              using errcode = '22023';
          end if;
          if coalesce(action_row.action_config ->> 'priority','normal') not in ('low','normal','high','urgent') then
            raise exception 'Invalid automation task priority' using errcode = '22023';
          end if;
          insert into public.organization_tasks(
            organization_id,title,description,status,priority,creator_id,assignee_id,
            due_at,timezone,source_type,source_event_id
          ) values (
            execution_row.organization_id,
            btrim(action_row.action_config ->> 'title'),
            nullif(btrim(action_row.action_config ->> 'description'),''),
            'open',coalesce(action_row.action_config ->> 'priority','normal'),
            owner_user,target_user,
            nullif(action_row.action_config ->> 'due_at','')::timestamptz,
            coalesce(nullif(action_row.action_config ->> 'timezone',''),'UTC'),
            'automation',execution_row.event_id
          ) returning id into task_id;

          if not exists (
            select 1 from pg_catalog.pg_timezone_names z
            where z.name = coalesce(nullif(action_row.action_config ->> 'timezone',''),'UTC')
          ) then
            raise exception 'Invalid task timezone' using errcode = '22023';
          end if;

          insert into public.audit_logs(
            organization_id,actor_user_id,action,entity_type,entity_id,metadata
          ) values (
            execution_row.organization_id,owner_user,'task.created',
            'organization_task',task_id,
            jsonb_build_object('source','automation','automation_execution_id',execution_row.id)
          );
          update public.automation_execution_actions
          set state = 'succeeded',attempt_count = attempt_count + 1,
              output_reference = jsonb_build_object('task_id',task_id),finished_at = now()
          where id = action_row.id;
          success_count := success_count + 1;

        elsif action_row.action_type = 'in_app_notice' then
          target_user := coalesce(nullif(action_row.action_config ->> 'user_id','')::uuid,owner_user);
          if not exists (
            select 1 from public.organization_memberships m
            where m.organization_id = execution_row.organization_id
              and m.user_id = target_user and m.status = 'active'
          ) then
            raise exception 'Automation notification recipient is not an active tenant member'
              using errcode = '42501';
          end if;
          if char_length(btrim(coalesce(action_row.action_config ->> 'title',''))) not between 2 and 140
             or char_length(btrim(coalesce(action_row.action_config ->> 'body',''))) not between 2 and 500 then
            raise exception 'Automation notification title or body has invalid length'
              using errcode = '22023';
          end if;
          insert into public.user_notifications(
            organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
          ) values (
            execution_row.organization_id,target_user,'automation_notice',
            btrim(action_row.action_config ->> 'title'),
            btrim(action_row.action_config ->> 'body'),
            '/app/' || execution_row.organization_id::text || '/tasks',
            'automation:' || execution_row.id::text || ':' || action_row.ordinal::text,
            jsonb_build_object('execution_id',execution_row.id,'event_id',execution_row.event_id)
          ) on conflict(user_id,dedupe_key) do nothing;
          update public.automation_execution_actions
          set state = 'succeeded',attempt_count = attempt_count + 1,
              output_reference = jsonb_build_object('user_id',target_user),finished_at = now()
          where id = action_row.id;
          success_count := success_count + 1;

        elsif action_row.action_type = 'request_approval' then
          update public.automation_execution_actions
          set state = 'awaiting_approval',attempt_count = attempt_count + 1
          where id = action_row.id;
          approval_waiting := true;
          exit;
        end if;
      exception when others then
        update public.automation_execution_actions
        set state = 'failed',attempt_count = attempt_count + 1,
            failure_code = 'automation_action_failed',finished_at = now()
        where id = action_row.id;
        failed_count := failed_count + 1;
      end;
    end loop;

    if approval_waiting then
      update public.automation_executions
      set state = 'awaiting_approval'
      where id = execution_row.id;
    else
      update public.automation_execution_actions
      set state = 'skipped',finished_at = now()
      where execution_id = execution_row.id and state = 'pending';
      select count(*) filter (where state = 'failed'),
             count(*) filter (where state = 'succeeded'),
             count(*) filter (where state = 'skipped')
      into failed_count,success_count,skipped_count
      from public.automation_execution_actions
      where execution_id = execution_row.id;
      update public.automation_executions
      set state = case
        when failed_count > 0 and success_count > 0 then 'partially_succeeded'
        when failed_count > 0 then 'failed'
        else 'succeeded'
      end,
      finished_at = now(),
      failure_code = case when failed_count > 0 then 'one_or_more_actions_failed' else null end
      where id = execution_row.id;
      if failed_count = 0 then succeeded_count := succeeded_count + 1; end if;
    end if;
  end loop;

  return jsonb_build_object(
    'executions_processed',processed_count,
    'executions_succeeded',succeeded_count
  );
end;
$$;

revoke all on function public.execute_automation_actions(integer)
from public, anon, authenticated;
grant execute on function public.execute_automation_actions(integer) to service_role;
