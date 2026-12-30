-- Task hierarchy: parent/child tasks with organization isolation and cycle prevention.
alter table public.organization_tasks
  add column if not exists parent_task_id uuid
    references public.organization_tasks(id) on delete set null;

create index if not exists organization_tasks_parent
  on public.organization_tasks (organization_id, parent_task_id, created_at);

create or replace function public.guard_organization_task_hierarchy()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  creates_cycle boolean;
begin
  if new.parent_task_id is null then
    return new;
  end if;

  if new.parent_task_id = new.id then
    raise exception 'A task cannot be its own parent' using errcode = '23514';
  end if;

  if not exists (
    select 1 from public.organization_tasks parent
    where parent.id = new.parent_task_id
      and parent.organization_id = new.organization_id
  ) then
    raise exception 'Parent task must belong to the same organization' using errcode = '23514';
  end if;

  with recursive ancestors(id, parent_task_id) as (
    select id, parent_task_id
    from public.organization_tasks
    where id = new.parent_task_id
      and organization_id = new.organization_id
    union all
    select parent.id, parent.parent_task_id
    from public.organization_tasks parent
    join ancestors child on parent.id = child.parent_task_id
    where parent.organization_id = new.organization_id
  )
  select exists(select 1 from ancestors where id = new.id) into creates_cycle;

  if creates_cycle then
    raise exception 'Task hierarchy cannot contain cycles' using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_organization_task_hierarchy() from public, anon, authenticated;

drop trigger if exists organization_tasks_guard_hierarchy on public.organization_tasks;
create trigger organization_tasks_guard_hierarchy
before insert or update of parent_task_id, organization_id on public.organization_tasks
for each row execute function public.guard_organization_task_hierarchy();

grant insert (organization_id, title, description, priority, status, due_at, assigned_to, parent_task_id, created_by, updated_by)
  on public.organization_tasks to authenticated;
grant update (title, description, priority, status, due_at, assigned_to, parent_task_id, updated_by)
  on public.organization_tasks to authenticated;
