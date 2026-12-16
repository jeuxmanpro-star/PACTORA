-- Append-only task discussions with tenant-scoped visibility and notifications.
create table public.organization_task_comments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  task_id uuid not null references public.organization_tasks(id) on delete restrict,
  author_id uuid not null,
  body text not null,
  created_at timestamptz not null default now(),
  constraint organization_task_comments_author_member
    foreign key (organization_id,author_id)
    references public.organization_memberships(organization_id,user_id) on delete restrict,
  constraint organization_task_comments_body_length
    check (char_length(btrim(body)) between 1 and 2000)
);

create index organization_task_comments_task_created_idx
  on public.organization_task_comments(task_id,created_at desc,id desc);

alter table public.organization_task_comments enable row level security;
revoke all on public.organization_task_comments from anon,authenticated;
grant select on public.organization_task_comments to authenticated;

create policy organization_task_comments_select_scope
on public.organization_task_comments
for select to authenticated
using (
  exists (
    select 1
    from public.organization_tasks t
    join public.organization_memberships m
      on m.organization_id = t.organization_id
     and m.user_id = auth.uid()
     and m.status = 'active'
    where t.id = organization_task_comments.task_id
      and t.organization_id = organization_task_comments.organization_id
      and (
        t.creator_id = auth.uid()
        or t.assignee_id = auth.uid()
        or m.role in ('owner','admin','manager')
      )
  )
);

create or replace function public.add_organization_task_comment(
  target_task_id uuid,
  comment_body text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  task_row public.organization_tasks%rowtype;
  comment_id uuid;
  recipient_id uuid;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if comment_body is null or char_length(btrim(comment_body)) not between 1 and 2000 then
    raise exception 'Comment must contain 1 to 2000 characters' using errcode = '22023';
  end if;

  select t.* into task_row
  from public.organization_tasks t
  where t.id = target_task_id
  for update;
  if not found then
    raise exception 'Task not found' using errcode = 'P0002';
  end if;
  if task_row.status = 'cancelled' then
    raise exception 'Cancelled tasks cannot receive comments' using errcode = '23514';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = task_row.organization_id
      and m.user_id = actor_id and m.status = 'active'
      and (
        m.role in ('owner','admin','manager')
        or actor_id in (task_row.creator_id,task_row.assignee_id)
      )
  ) then
    raise exception 'Task discussion access denied' using errcode = '42501';
  end if;

  insert into public.organization_task_comments(
    organization_id,task_id,author_id,body
  ) values (
    task_row.organization_id,target_task_id,actor_id,btrim(comment_body)
  ) returning id into comment_id;

  insert into public.audit_logs(
    organization_id,actor_user_id,action,entity_type,entity_id,metadata
  ) values (
    task_row.organization_id,actor_id,'task.comment_added','organization_task',target_task_id,
    jsonb_build_object('comment_id',comment_id)
  );

  for recipient_id in
    select distinct participant_id
    from (values (task_row.creator_id),(task_row.assignee_id)) participants(participant_id)
    where participant_id <> actor_id
  loop
    insert into public.user_notifications(
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    ) values (
      task_row.organization_id,recipient_id,'task_updated','Nouveau commentaire sur une tâche',
      'Un nouveau commentaire a été ajouté à : ' || task_row.title,
      '/app/' || task_row.organization_id::text || '/tasks',
      'task-comment:' || comment_id::text || ':' || recipient_id::text,
      jsonb_build_object('task_id',target_task_id,'comment_id',comment_id)
    ) on conflict(user_id,dedupe_key) do nothing;
  end loop;

  return comment_id;
end;
$$;

revoke all on function public.add_organization_task_comment(uuid,text) from public,anon;
grant execute on function public.add_organization_task_comment(uuid,text) to authenticated;
