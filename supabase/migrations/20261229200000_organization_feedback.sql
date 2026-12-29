-- Organization-scoped product feedback with user-level read access and append-only submissions.
create table public.organization_feedback (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  category text not null check (category in ('bug','idea','usability','other')),
  rating smallint not null check (rating between 1 and 5),
  message text not null,
  page_path text,
  status text not null default 'new' check (status in ('new','reviewing','resolved','closed')),
  created_at timestamptz not null default now(),
  constraint organization_feedback_message_length check (char_length(btrim(message)) between 10 and 3000),
  constraint organization_feedback_page_path check (
    page_path is null or (char_length(page_path) <= 300 and page_path like '/%' and page_path not like '//%')
  )
);
create index organization_feedback_org_created_idx on public.organization_feedback (organization_id, created_at desc);
create index organization_feedback_user_created_idx on public.organization_feedback (user_id, created_at desc);
alter table public.organization_feedback enable row level security;
revoke all on public.organization_feedback from anon, authenticated;
grant select on public.organization_feedback to authenticated;
grant insert (organization_id, user_id, category, rating, message, page_path)
  on public.organization_feedback to authenticated;
create policy organization_feedback_select_own on public.organization_feedback
for select to authenticated using (
  user_id = (select auth.uid()) and exists (
    select 1 from public.organization_memberships membership
    where membership.organization_id = organization_feedback.organization_id
      and membership.user_id = (select auth.uid()) and membership.status = 'active'
  )
);
create policy organization_feedback_insert_active_member on public.organization_feedback
for insert to authenticated with check (
  user_id = (select auth.uid()) and status = 'new' and exists (
    select 1 from public.organization_memberships membership
    where membership.organization_id = organization_feedback.organization_id
      and membership.user_id = (select auth.uid()) and membership.status = 'active'
  )
);
comment on table public.organization_feedback is
  'Private organization-scoped user feedback. Submissions are append-only for client roles; triage is server/admin-only.';

-- Serialize submissions per user and cap feedback spam to five entries per rolling hour.
create or replace function public.enforce_organization_feedback_rate_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  recent_count integer;
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(new.user_id::text, 0));
  select count(*)::integer into recent_count
  from public.organization_feedback
  where user_id = new.user_id
    and created_at >= now() - interval '1 hour';
  if recent_count >= 5 then
    raise exception using errcode = 'P0001', message = 'feedback_rate_limited';
  end if;
  return new;
end;
$$;
revoke all on function public.enforce_organization_feedback_rate_limit() from public, anon, authenticated;
create trigger organization_feedback_rate_limit
before insert on public.organization_feedback
for each row execute function public.enforce_organization_feedback_rate_limit();
