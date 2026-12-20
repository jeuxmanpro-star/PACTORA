create table if not exists public.marketplace_pact_reports (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.marketplace_pact_packages(id) on delete cascade,
  reporter_user_id uuid not null references auth.users(id) on delete cascade,
  reason text not null check (reason in ('copyright','malware','fraud','misleading','privacy','other')),
  details text not null check (char_length(btrim(details)) between 10 and 1500),
  status text not null default 'pending' check (status in ('pending','reviewed','dismissed')),
  moderator_user_id uuid references auth.users(id) on delete set null,
  moderator_note text,
  moderated_at timestamptz,
  created_at timestamptz not null default now(),
  unique(package_id, reporter_user_id)
);
create index if not exists marketplace_pact_reports_queue_idx
  on public.marketplace_pact_reports(created_at asc) where status='pending';
alter table public.marketplace_pact_reports enable row level security;
revoke all on public.marketplace_pact_reports from anon, authenticated;
grant insert on public.marketplace_pact_reports to authenticated;
create policy marketplace_pact_reports_submit on public.marketplace_pact_reports
  for insert to authenticated with check (
    reporter_user_id = auth.uid()
    and exists (select 1 from public.marketplace_pact_packages p
      where p.id = package_id and p.status = 'published'
      and p.publisher_user_id <> auth.uid())
  );

create or replace function public.list_marketplace_pact_reports(p_limit integer default 100)
returns table (
  report_id uuid, package_id uuid, package_title text, creator_name text,
  reason text, details text, created_at timestamptz, reporter_user_id uuid
)
language plpgsql stable security definer set search_path = public
as $$
begin
  if coalesce(auth.jwt()->'app_metadata'->>'role','') not in ('marketplace_moderator','platform_admin') then
    raise exception 'Marketplace moderation permission required' using errcode='42501';
  end if;
  return query
    select r.id, r.package_id, p.title, p.creator_name, r.reason, r.details, r.created_at, r.reporter_user_id
    from public.marketplace_pact_reports r
    join public.marketplace_pact_packages p on p.id=r.package_id
    where r.status='pending'
    order by r.created_at asc
    limit greatest(1,least(coalesce(p_limit,100),200));
end;
$$;
revoke all on function public.list_marketplace_pact_reports(integer) from public, anon;
grant execute on function public.list_marketplace_pact_reports(integer) to authenticated;

create or replace function public.moderate_marketplace_pact_report(
  p_report_id uuid, p_decision text, p_note text default null
)
returns void
language plpgsql security definer set search_path = public
as $$
declare v_report public.marketplace_pact_reports%rowtype;
begin
  if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role','') not in ('marketplace_moderator','platform_admin') then
    raise exception 'Marketplace moderation permission required' using errcode='42501';
  end if;
  if p_decision not in ('dismiss','hide','remove') then
    raise exception 'Invalid moderation decision';
  end if;
  select * into v_report from public.marketplace_pact_reports
    where id=p_report_id and status='pending' for update;
  if not found then raise exception 'Pending report not found'; end if;
  if p_decision='hide' then
    update public.marketplace_pact_packages set status='unlisted'
      where id=v_report.package_id and status='published';
  elsif p_decision='remove' then
    update public.marketplace_pact_packages set status='archived'
      where id=v_report.package_id and status in ('published','unlisted');
  end if;
  update public.marketplace_pact_reports
    set status=case when p_decision='dismiss' then 'dismissed' else 'reviewed' end,
        moderator_user_id=auth.uid(), moderator_note=nullif(left(btrim(coalesce(p_note,'')),1000),''),
        moderated_at=now()
    where id=p_report_id;
end;
$$;
revoke all on function public.moderate_marketplace_pact_report(uuid,text,text) from public, anon;
grant execute on function public.moderate_marketplace_pact_report(uuid,text,text) to authenticated;
