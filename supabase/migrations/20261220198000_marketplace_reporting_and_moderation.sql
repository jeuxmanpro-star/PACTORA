create table if not exists public.marketplace_moderators (
  user_id uuid primary key references auth.users(id) on delete cascade,
  granted_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.marketplace_moderators enable row level security;
revoke all on public.marketplace_moderators from anon, authenticated;
grant all on public.marketplace_moderators to service_role;

create or replace function public.is_marketplace_moderator()
returns boolean language sql stable security definer set search_path = public
as $$ select exists (select 1 from public.marketplace_moderators where user_id = auth.uid()); $$;
revoke all on function public.is_marketplace_moderator() from public, anon;
grant execute on function public.is_marketplace_moderator() to authenticated;

create table if not exists public.marketplace_pact_reports (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.marketplace_pact_packages(id) on delete cascade,
  review_id uuid references public.marketplace_pact_reviews(id) on delete cascade,
  reporter_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('copyright','malware_or_security','misleading','spam','abusive_content','license_violation','other')),
  details text not null default '' check (char_length(details) <= 1600),
  status text not null default 'open' check (status in ('open','in_review','resolved','dismissed')),
  resolution_note text not null default '' check (char_length(resolution_note) <= 1600),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists marketplace_pact_reports_queue_idx on public.marketplace_pact_reports(status, created_at desc);
create index if not exists marketplace_pact_reports_reporter_idx on public.marketplace_pact_reports(reporter_user_id, created_at desc);
create unique index if not exists marketplace_pact_reports_open_duplicate_idx
  on public.marketplace_pact_reports(reporter_user_id, package_id, coalesce(review_id, '00000000-0000-0000-0000-000000000000'::uuid))
  where status in ('open','in_review');
alter table public.marketplace_pact_reports enable row level security;
revoke all on public.marketplace_pact_reports from anon, authenticated;
grant select, insert on public.marketplace_pact_reports to authenticated;
drop policy if exists marketplace_pact_reports_read_own_or_moderator on public.marketplace_pact_reports;
create policy marketplace_pact_reports_read_own_or_moderator on public.marketplace_pact_reports for select to authenticated
using (reporter_user_id = auth.uid() or public.is_marketplace_moderator());
drop policy if exists marketplace_pact_reports_submit on public.marketplace_pact_reports;
create policy marketplace_pact_reports_submit on public.marketplace_pact_reports for insert to authenticated
with check (
  reporter_user_id = auth.uid()
  and exists (select 1 from public.marketplace_pact_packages p where p.id = package_id and p.status = 'published' and p.publisher_user_id <> auth.uid())
  and (review_id is null or exists (
    select 1 from public.marketplace_pact_reviews r
    where r.id = review_id and r.package_id = package_id and r.status = 'published' and r.reviewer_user_id <> auth.uid()
  ))
);
drop trigger if exists marketplace_pact_reports_set_updated_at on public.marketplace_pact_reports;
create trigger marketplace_pact_reports_set_updated_at before update on public.marketplace_pact_reports
for each row execute function public.set_updated_at();

create table if not exists public.marketplace_pact_moderation_events (
  id uuid primary key default gen_random_uuid(),
  report_id uuid not null references public.marketplace_pact_reports(id) on delete cascade,
  moderator_user_id uuid not null references auth.users(id) on delete restrict,
  action text not null check (action in ('marked_in_review','hide_package','restore_package','hide_review','restore_review','dismiss_report','resolve_report')),
  previous_status text,
  next_status text,
  note text not null default '' check (char_length(note) <= 1600),
  created_at timestamptz not null default now()
);
alter table public.marketplace_pact_moderation_events enable row level security;
revoke all on public.marketplace_pact_moderation_events from anon, authenticated;
grant select on public.marketplace_pact_moderation_events to authenticated;
drop policy if exists marketplace_pact_moderation_events_read on public.marketplace_pact_moderation_events;
create policy marketplace_pact_moderation_events_read on public.marketplace_pact_moderation_events for select to authenticated
using (public.is_marketplace_moderator());

create or replace function public.moderate_marketplace_pact_report(p_report_id uuid, p_action text, p_note text default '')
returns public.marketplace_pact_reports
language plpgsql security definer set search_path = public
as $$
declare v_report public.marketplace_pact_reports; v_previous text; v_next text; v_event text;
begin
  if auth.uid() is null or not public.is_marketplace_moderator() then raise exception 'Marketplace moderator permission required'; end if;
  if char_length(coalesce(p_note,'')) > 1600 then raise exception 'Moderation note is too long'; end if;
  select * into v_report from public.marketplace_pact_reports where id=p_report_id for update;
  if not found then raise exception 'Report not found'; end if;
  if p_action='marked_in_review' then
    update public.marketplace_pact_reports set status='in_review',reviewed_by=auth.uid(),reviewed_at=now() where id=p_report_id returning * into v_report;
    v_event:=p_action;
  elsif p_action='hide_package' and v_report.review_id is null then
    update public.marketplace_pact_packages set status='unlisted' where id=v_report.package_id and status='published' returning status into v_next;
    if v_next is null then raise exception 'Package is not currently published'; end if;
    v_previous:='published'; v_event:=p_action;
    update public.marketplace_pact_reports set status='resolved',resolution_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_report_id returning * into v_report;
  elsif p_action='restore_package' and v_report.review_id is null then
    update public.marketplace_pact_packages set status='published' where id=v_report.package_id and status='unlisted' returning status into v_next;
    if v_next is null then raise exception 'Package cannot be restored from its current state'; end if;
    v_previous:='unlisted'; v_event:=p_action;
    update public.marketplace_pact_reports set status='resolved',resolution_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_report_id returning * into v_report;
  elsif p_action='hide_review' and v_report.review_id is not null then
    update public.marketplace_pact_reviews set status='hidden' where id=v_report.review_id and status='published' returning status into v_next;
    if v_next is null then raise exception 'Review is not currently published'; end if;
    v_previous:='published'; v_event:=p_action;
    update public.marketplace_pact_reports set status='resolved',resolution_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_report_id returning * into v_report;
  elsif p_action='restore_review' and v_report.review_id is not null then
    update public.marketplace_pact_reviews set status='published' where id=v_report.review_id and status='hidden' returning status into v_next;
    if v_next is null then raise exception 'Review cannot be restored from its current state'; end if;
    v_previous:='hidden'; v_event:=p_action;
    update public.marketplace_pact_reports set status='resolved',resolution_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_report_id returning * into v_report;
  elsif p_action='dismiss_report' then
    update public.marketplace_pact_reports set status='dismissed',resolution_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_report_id returning * into v_report;
    v_event:=p_action;
  elsif p_action='resolve_report' then
    update public.marketplace_pact_reports set status='resolved',resolution_note=coalesce(p_note,''),reviewed_by=auth.uid(),reviewed_at=now() where id=p_report_id returning * into v_report;
    v_event:=p_action;
  else raise exception 'Unsupported moderation action';
  end if;
  insert into public.marketplace_pact_moderation_events(report_id,moderator_user_id,action,previous_status,next_status,note)
  values(p_report_id,auth.uid(),v_event,v_previous,v_next,coalesce(p_note,''));
  return v_report;
end;
$$;
revoke all on function public.moderate_marketplace_pact_report(uuid,text,text) from public,anon;
grant execute on function public.moderate_marketplace_pact_report(uuid,text,text) to authenticated;