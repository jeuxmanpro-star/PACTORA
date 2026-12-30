\set ON_ERROR_STOP on

begin;
select set_config('request.jwt.claims', '{"role":"service_role"}', true);

do $test$
declare
  v_org uuid;
  v_owner uuid;
  v_workflow_ids uuid[];
  v_claimed integer;
begin
  select o.id, m.user_id
  into v_org, v_owner
  from public.organizations o
  join public.organization_memberships m on m.organization_id = o.id
  where m.status = 'active' and m.role = 'owner'
  order by o.created_at
  limit 1;

  if v_org is null or v_owner is null then
    raise exception 'Workflow schedule batch test requires an owner organization fixture';
  end if;

  with inserted as (
    insert into public.organization_workflows(
      id, organization_id, name, workflow_data, created_by, updated_by, is_enabled
    )
    select
      gen_random_uuid(),
      v_org,
      'TEST schedule batch ' || g,
      jsonb_build_object(
        'name', 'Schedule batch test',
        'layoutDirection', 'DOWN',
        'nodes', jsonb_build_array(jsonb_build_object(
          'id', 'schedule-trigger',
          'type', 'pactora-schedule',
          'data', jsonb_build_object('schedule', 'daily')
        )),
        'edges', '[]'::jsonb,
        'globalVariables', '{}'::jsonb
      ),
      v_owner,
      v_owner,
      true
    from generate_series(1, 501) g
    returning id
  )
  select array_agg(id) into v_workflow_ids from inserted;

  select count(*)
  into v_claimed
  from public.claim_due_organization_workflows(now()) claimed
  where claimed.workflow_id = any(v_workflow_ids)
    and claimed.schedule_type = 'daily';

  if v_claimed <> 501 then
    raise exception 'Scheduled workflow batch was truncated: expected 501 claims, got %', v_claimed;
  end if;
end;
$test$;

rollback;
