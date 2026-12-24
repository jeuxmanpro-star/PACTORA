drop index if exists public.organization_workflow_runs_event_once;
create unique index organization_workflow_runs_event_once
  on public.organization_workflow_runs(workflow_id,trigger_event_id)
  where trigger_event_id is not null and trigger_type='event';
