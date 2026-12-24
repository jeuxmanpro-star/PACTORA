-- Activate event-driven organization automations and deduplicate event starts.
alter table public.organization_workflows
  add column if not exists is_enabled boolean not null default false;

alter table public.organization_workflow_runs
  alter column started_by drop not null,
  add column if not exists trigger_event_id uuid,
  add column if not exists trigger_event_type text,
  add column if not exists trigger_payload jsonb not null default '{}'::jsonb;

alter table public.organization_workflow_runs
  drop constraint if exists organization_workflow_runs_trigger_type_check;
alter table public.organization_workflow_runs
  add constraint organization_workflow_runs_trigger_type_check
  check (trigger_type in ('manual','event'));

alter table public.organization_workflow_runs
  add constraint organization_workflow_runs_event_payload_check
  check (jsonb_typeof(trigger_payload) = 'object' and pg_column_size(trigger_payload) <= 65536);

create unique index if not exists organization_workflow_runs_event_once
  on public.organization_workflow_runs(workflow_id, trigger_event_id)
  where trigger_event_id is not null;
create index if not exists organization_workflows_enabled_org
  on public.organization_workflows(organization_id, updated_at desc)
  where is_enabled = true;
