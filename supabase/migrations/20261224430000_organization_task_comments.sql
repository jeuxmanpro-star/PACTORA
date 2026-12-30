-- Task collaboration: immutable comments visible to organization members.
create table if not exists public.organization_task_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  task_id uuid not null references public.organization_tasks(id) on delete cascade,
  author_user_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at timestamptz not null default now()
);
create index if not exists organization_task_comments_task_recent
  on public.organization_task_comments (organization_id, task_id, created_at asc);

alter table public.organization_task_comments enable row level security;
revoke all on public.organization_task_comments from public, anon, authenticated;
grant select, insert on public.organization_task_comments to authenticated;
grant all on public.organization_task_comments to service_role;

drop policy if exists organization_task_comments_read_members on public.organization_task_comments;
create policy organization_task_comments_read_members
  on public.organization_task_comments for select to authenticated
  using (public.is_org_member(organization_id));

drop policy if exists organization_task_comments_insert_editors on public.organization_task_comments;
create policy organization_task_comments_insert_editors
  on public.organization_task_comments for insert to authenticated
  with check (
    public.can_edit_org(organization_id)
    and author_user_id = (select auth.uid())
    and exists (
      select 1 from public.organization_tasks t
      where t.id = organization_task_comments.task_id
        and t.organization_id = organization_task_comments.organization_id
    )
  );

create or replace function public.audit_organization_task_comment()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public as $$
begin
  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (new.organization_id, new.author_user_id, 'task.comment_added',
    'organization_task', new.task_id, jsonb_build_object('comment_id', new.id));
  return new;
end;
$$;
revoke all on function public.audit_organization_task_comment() from public, anon, authenticated;
drop trigger if exists organization_task_comments_audit on public.organization_task_comments;
create trigger organization_task_comments_audit after insert on public.organization_task_comments
for each row execute function public.audit_organization_task_comment();
