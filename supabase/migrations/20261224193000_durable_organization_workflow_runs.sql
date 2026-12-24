-- Durable execution records for organization automation scenarios.
create table public.organization_workflow_runs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  workflow_id uuid not null references public.organization_workflows(id) on delete cascade,
  started_by uuid not null references auth.users(id) on delete restrict,
  engine_run_id text,
  trigger_type text not null default 'manual' check (trigger_type in ('manual')),
  status text not null default 'pending' check (status in ('pending','running','succeeded','failed')),
  step_logs jsonb not null default '[]'::jsonb check (jsonb_typeof(step_logs) = 'array'),
  error_message text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  constraint organization_workflow_runs_error_length check (error_message is null or char_length(error_message) <= 1000)
);
create index organization_workflow_runs_workflow_created
  on public.organization_workflow_runs(workflow_id, created_at desc);
create index organization_workflow_runs_org_created
  on public.organization_workflow_runs(organization_id, created_at desc);
alter table public.organization_workflow_runs enable row level security;
revoke all on public.organization_workflow_runs from anon, authenticated;
grant select on public.organization_workflow_runs to authenticated;
create policy organization_workflow_runs_read_members
  on public.organization_workflow_runs for select to authenticated
  using (public.is_org_member(organization_id));

-- Only the trusted workflow executor can append execution history.
create or replace function public.append_organization_workflow_run_log(p_run_id uuid, p_entry jsonb)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if jsonb_typeof(p_entry) <> 'object' or pg_column_size(p_entry) > 4096 then
    raise exception 'Invalid workflow log entry' using errcode = '22023';
  end if;
  update public.organization_workflow_runs
  set step_logs = step_logs || jsonb_build_array(p_entry)
  where id = p_run_id;
  if not found then raise exception 'Workflow run not found' using errcode = 'P0002'; end if;
end;
$$;
revoke all on function public.append_organization_workflow_run_log(uuid,jsonb) from public, anon, authenticated;
grant execute on function public.append_organization_workflow_run_log(uuid,jsonb) to service_role;

-- Automation notices share the existing private notification centre, with a distinct type.
alter table public.user_notifications
  drop constraint if exists user_notifications_notification_type_check;
alter table public.user_notifications
  add constraint user_notifications_notification_type_check
  check (notification_type in (
    'contract_approval','obligation_reminder','obligation_escalation','automation'
  ));
