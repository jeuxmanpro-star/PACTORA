-- Enforce truthful actor attribution for authenticated task writes.
drop policy if exists organization_tasks_insert_editors on public.organization_tasks;
create policy organization_tasks_insert_editors
  on public.organization_tasks for insert to authenticated
  with check (
    public.can_edit_org(organization_id)
    and created_by = (select auth.uid())
    and updated_by = (select auth.uid())
    and source_workflow_run_id is null
    and source_workflow_node_id is null
  );

drop policy if exists organization_tasks_update_editors on public.organization_tasks;
create policy organization_tasks_update_editors
  on public.organization_tasks for update to authenticated
  using (public.can_edit_org(organization_id))
  with check (
    public.can_edit_org(organization_id)
    and updated_by = (select auth.uid())
  );
