-- Automation operations center: safe inspection and operator-controlled recovery.
create or replace function public.get_automation_operations_snapshot(target_organization_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = pg_catalog, public
as $$
declare
  result jsonb;
begin
  if auth.uid() is null or not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then
    raise exception 'Active organization manager required' using errcode = '42501';
  end if;

  select jsonb_build_object(
    'dead_letter_count', (
      select count(*) from public.automation_event_outbox e
      where e.organization_id = target_organization_id and e.state = 'dead_letter'
    ),
    'failed_execution_count', (
      select count(*) from public.automation_executions e
      where e.organization_id = target_organization_id and e.state = 'failed'
    ),
    'partial_execution_count', (
      select count(*) from public.automation_executions e
      where e.organization_id = target_organization_id and e.state = 'partially_succeeded'
    ),
    'dead_letters', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'event_type', e.event_type, 'subject_type', e.subject_type,
        'attempts', e.attempts, 'last_error_code', e.last_error_code,
        'created_at', e.created_at
      ) order by e.created_at desc)
      from (
        select id,event_type,subject_type,attempts,last_error_code,created_at
        from public.automation_event_outbox
        where organization_id = target_organization_id and state = 'dead_letter'
        order by created_at desc limit 10
      ) e
    ), '[]'::jsonb),
    'failed_executions', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', e.id, 'rule_id', e.rule_id, 'state', e.state,
        'failure_code', e.failure_code, 'created_at', e.created_at,
        'failed_action_count', (
          select count(*) from public.automation_execution_actions a
          where a.organization_id = e.organization_id
            and a.execution_id = e.id and a.state = 'failed'
        )
      ) order by e.created_at desc)
      from (
        select id,organization_id,rule_id,state,failure_code,created_at
        from public.automation_executions
        where organization_id = target_organization_id
          and state in ('failed','partially_succeeded')
        order by created_at desc limit 10
      ) e
    ), '[]'::jsonb)
  ) into result;
  return result;
end;
$$;

create or replace function public.retry_automation_execution(
  target_organization_id uuid,
  target_execution_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  execution_row public.automation_executions%rowtype;
  reset_count integer;
begin
  if auth.uid() is null or not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then
    raise exception 'Active organization manager required' using errcode = '42501';
  end if;

  select * into execution_row
  from public.automation_executions
  where id = target_execution_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Automation execution not found' using errcode = 'P0002';
  end if;
  if execution_row.state not in ('failed','partially_succeeded') then
    raise exception 'Only failed or partially succeeded executions can be retried' using errcode = '22023';
  end if;

  update public.automation_execution_actions
  set state = 'pending', failure_code = null, finished_at = null
  where organization_id = target_organization_id
    and execution_id = target_execution_id and state = 'failed';
  get diagnostics reset_count = row_count;
  if reset_count = 0 then
    raise exception 'No failed actions are available to retry' using errcode = '22023';
  end if;

  update public.automation_executions
  set state = 'queued', finished_at = null, failure_code = null
  where id = target_execution_id and organization_id = target_organization_id;

  insert into public.audit_logs(
    organization_id,actor_user_id,action,entity_type,entity_id,metadata
  ) values (
    target_organization_id,auth.uid(),'automation.execution_retry_requested',
    'automation_execution',target_execution_id,
    jsonb_build_object('retried_failed_actions',reset_count)
  );

  return jsonb_build_object('execution_id',target_execution_id,'actions_requeued',reset_count);
end;
$$;

create or replace function public.retry_automation_dead_letter(
  target_organization_id uuid,
  target_event_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  event_row public.automation_event_outbox%rowtype;
begin
  if auth.uid() is null or not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then
    raise exception 'Active organization manager required' using errcode = '42501';
  end if;

  select * into event_row
  from public.automation_event_outbox
  where id = target_event_id and organization_id = target_organization_id
  for update;
  if not found then
    raise exception 'Automation event not found' using errcode = 'P0002';
  end if;
  if event_row.state <> 'dead_letter' then
    raise exception 'Only dead-letter events can be retried' using errcode = '22023';
  end if;

  update public.automation_event_outbox
  set state = 'retry_wait', attempts = 0, available_at = now(),
      lease_token = null, lease_expires_at = null, processed_at = null,
      last_error_code = null
  where id = target_event_id and organization_id = target_organization_id;

  insert into public.audit_logs(
    organization_id,actor_user_id,action,entity_type,entity_id,metadata
  ) values (
    target_organization_id,auth.uid(),'automation.event_retry_requested',
    'automation_event',target_event_id,
    jsonb_build_object('previous_attempts',event_row.attempts,'event_type',event_row.event_type)
  );

  return jsonb_build_object('event_id',target_event_id,'state','retry_wait');
end;
$$;

revoke all on function public.get_automation_operations_snapshot(uuid) from public,anon;
revoke all on function public.retry_automation_execution(uuid,uuid) from public,anon;
revoke all on function public.retry_automation_dead_letter(uuid,uuid) from public,anon;
grant execute on function public.get_automation_operations_snapshot(uuid) to authenticated;
grant execute on function public.retry_automation_execution(uuid,uuid) to authenticated;
grant execute on function public.retry_automation_dead_letter(uuid,uuid) to authenticated;
