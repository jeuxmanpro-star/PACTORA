alter table public.organization_workflow_runs
  add column if not exists trigger_schedule_key text;
alter table public.organization_workflow_runs
  drop constraint if exists organization_workflow_runs_trigger_type_check;
alter table public.organization_workflow_runs
  add constraint organization_workflow_runs_trigger_type_check
  check (trigger_type in ('manual','event','schedule'));
create unique index if not exists organization_workflow_runs_schedule_once
  on public.organization_workflow_runs(workflow_id,trigger_schedule_key)
  where trigger_schedule_key is not null;

create or replace function public.claim_due_organization_workflows(target_now timestamptz default null)
returns table(run_id uuid,organization_id uuid,workflow_id uuid,trigger_node_id text,schedule_type text,trigger_payload jsonb)
language plpgsql security definer set search_path = pg_catalog,public as $$
declare item record; local_now timestamp; schedule_key text; new_run_id uuid; instant timestamptz := coalesce(target_now,now());
begin
  if coalesce(auth.jwt()->>'role','') <> 'service_role' then
    raise exception 'Service role required to claim scheduled workflows' using errcode='42501';
  end if;

  for item in
    select distinct on (w.id) w.id as workflow_id,w.organization_id,
      n.value->>'id' as trigger_node_id,
      coalesce(n.value->'data'->>'schedule','daily') as schedule_type,
      case when exists(select 1 from pg_timezone_names z where z.name=o.timezone)
        then o.timezone else 'UTC' end as timezone
    from public.organization_workflows w
    join public.organizations o on o.id=w.organization_id
    cross join lateral jsonb_array_elements(coalesce(w.workflow_data->'nodes','[]'::jsonb)) n(value)
    where w.is_enabled=true and n.value->>'type'='pactora-schedule'
      and coalesce(n.value->'data'->>'schedule','daily') in ('daily','weekly','monthly')
    order by w.id,n.value->>'id'
    limit 500
  loop
    local_now := instant at time zone item.timezone;
    if item.schedule_type='weekly' and extract(isodow from local_now::date) <> 1 then continue; end if;
    if item.schedule_type='monthly' and extract(day from local_now::date) <> 1 then continue; end if;
    schedule_key := case item.schedule_type
      when 'daily' then 'daily:' || to_char(local_now::date,'YYYY-MM-DD')
      when 'weekly' then 'weekly:' || to_char(local_now::date,'IYYY-"W"IW')
      when 'monthly' then 'monthly:' || to_char(local_now::date,'YYYY-MM')
    end;

    insert into public.organization_workflow_runs(
      organization_id,workflow_id,started_by,trigger_type,trigger_event_type,
      trigger_schedule_key,trigger_payload,status
    ) values (
      item.organization_id,item.workflow_id,null,'schedule',item.schedule_type,
      schedule_key,jsonb_build_object('schedule',item.schedule_type,'scheduleKey',schedule_key), 'pending'
    )
    on conflict(workflow_id,trigger_schedule_key) where trigger_schedule_key is not null
    do nothing returning id into new_run_id;

    if new_run_id is not null then
      run_id := new_run_id;
      organization_id := item.organization_id;
      workflow_id := item.workflow_id;
      trigger_node_id := item.trigger_node_id;
      schedule_type := item.schedule_type;
      trigger_payload := jsonb_build_object('schedule',item.schedule_type,'scheduleKey',schedule_key);
      return next;
    end if;
    new_run_id := null;
  end loop;
  return;
end $$;
revoke all on function public.claim_due_organization_workflows(timestamptz) from public,anon,authenticated;
grant execute on function public.claim_due_organization_workflows(timestamptz) to service_role;
