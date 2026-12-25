-- Tasks may only be assigned to collaborators who can act on them.
create or replace function public.guard_organization_task_lifecycle()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.assigned_to is not null and not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = new.organization_id
      and m.user_id = new.assigned_to
      and m.status = 'active'
      and m.role <> 'viewer'
  ) then
    raise exception 'Task assignee must be an active, non-viewer member of this organization'
      using errcode = '23514';
  end if;

  if tg_op = 'UPDATE' and (
    new.id is distinct from old.id
    or new.organization_id is distinct from old.organization_id
    or new.created_by is distinct from old.created_by
    or new.source_workflow_id is distinct from old.source_workflow_id
    or new.source_workflow_run_id is distinct from old.source_workflow_run_id
    or new.source_workflow_node_id is distinct from old.source_workflow_node_id
  ) then
    raise exception 'Task identity and workflow origin are immutable'
      using errcode = '42501';
  end if;

  new.updated_at := now();
  if new.status = 'completed' then
    new.completed_at := coalesce(new.completed_at, now());
  else
    new.completed_at := null;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_organization_task_lifecycle() from public, anon, authenticated;
