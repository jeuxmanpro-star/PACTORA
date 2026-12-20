-- Organization-scoped workflow definitions for the embedded PACTORA automation editor.
create table public.organization_workflows (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null,
  workflow_data jsonb not null default '{"name":"Nouveau scénario","globalVariables":{},"layoutDirection":"DOWN","nodes":[],"edges":[]}'::jsonb,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_workflows_name check (char_length(trim(name)) between 1 and 120),
  constraint organization_workflows_payload check (
    jsonb_typeof(workflow_data) = 'object'
    and jsonb_typeof(workflow_data->'nodes') = 'array'
    and jsonb_typeof(workflow_data->'edges') = 'array'
    and pg_column_size(workflow_data) <= 1048576
  )
);
create index organization_workflows_org_updated
  on public.organization_workflows (organization_id, updated_at desc);
alter table public.organization_workflows enable row level security;
grant select, insert, update on public.organization_workflows to authenticated;
create policy "organization_workflows_read_members"
  on public.organization_workflows for select to authenticated
  using (public.is_org_member(organization_id));
create policy "organization_workflows_create_editors"
  on public.organization_workflows for insert to authenticated
  with check (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_workflows.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
        and m.role in ('owner','admin','manager','member')
    )
    and created_by = auth.uid() and updated_by = auth.uid()
  );
create policy "organization_workflows_update_editors"
  on public.organization_workflows for update to authenticated
  using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_workflows.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
        and m.role in ('owner','admin','manager','member')
    )
  )
  with check (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = organization_workflows.organization_id
        and m.user_id = auth.uid() and m.status = 'active'
        and m.role in ('owner','admin','manager','member')
    )
    and updated_by = auth.uid()
  );
