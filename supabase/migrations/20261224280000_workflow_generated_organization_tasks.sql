-- Real tasks created by workflow actions, visible to active organization members.
create table public.organization_tasks (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  title text not null,
  description text,
  priority text not null default 'normal'
    check (priority in ('low','normal','high')),
  status text not null default 'open'
    check (status in ('open','in_progress','completed','cancelled')),
  due_at timestamptz,
  created_by uuid references auth.users(id) on delete set null,
  source_workflow_id uuid references public.organization_workflows(id) on delete set null,
  source_workflow_run_id uuid references public.organization_workflow_runs(id) on delete set null,
  source_workflow_node_id text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_tasks_title check (char_length(btrim(title)) between 2 and 180),
  constraint organization_tasks_description check (description is null or char_length(description) <= 2000),
  constraint organization_tasks_workflow_origin check (
    (source_workflow_run_id is null and source_workflow_node_id is null)
    or (source_workflow_run_id is not null and source_workflow_node_id is not null)
  )
);

create unique index organization_tasks_workflow_step_once
  on public.organization_tasks(source_workflow_run_id, source_workflow_node_id)
  where source_workflow_run_id is not null;

create index organization_tasks_org_status_due
  on public.organization_tasks(organization_id, status, due_at nulls last, created_at desc);

alter table public.organization_tasks enable row level security;
revoke all on table public.organization_tasks from anon, authenticated;
grant select on table public.organization_tasks to authenticated;
grant all on table public.organization_tasks to service_role;

create policy organization_tasks_read_members
  on public.organization_tasks for select to authenticated
  using (public.is_org_member(organization_id));
