-- Keep image proxy traffic on its own daily budget, independent from metadata fetches.
create table public.link_preview_image_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  request_count integer not null default 0 check (request_count between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_start)
);

create index link_preview_image_usage_period_idx
  on public.link_preview_image_usage(period_start, user_id);

alter table public.link_preview_image_usage enable row level security;
revoke all on public.link_preview_image_usage from public, anon, authenticated;

create or replace function public.consume_link_preview_image_quota(target_limit integer default 100)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  allowed boolean := false;
  utc_period date := timezone('UTC', now())::date;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_limit is null or target_limit not between 1 and 100 then
    raise exception 'Invalid image preview quota' using errcode = '22023';
  end if;

  insert into public.link_preview_image_usage as usage (user_id, period_start, request_count)
  values (actor_id, utc_period, 1)
  on conflict (user_id, period_start)
  do update set
    request_count = usage.request_count + 1,
    updated_at = now()
  where usage.request_count < target_limit
  returning true into allowed;

  return coalesce(allowed, false);
end;
$$;

revoke all on function public.consume_link_preview_image_quota(integer) from public, anon;
grant execute on function public.consume_link_preview_image_quota(integer) to authenticated;
