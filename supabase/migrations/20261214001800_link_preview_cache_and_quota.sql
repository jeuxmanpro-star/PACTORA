-- Safe external link previews: private metadata cache and per-user request budget.
create table public.link_preview_cache (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  url_hash text not null check (url_hash ~ '^[a-f0-9]{64}
  requested_url text not null check (char_length(requested_url) between 1 and 2048),
  final_url text not null check (char_length(final_url) between 1 and 2048),
  title text not null default '' check (char_length(title) <= 180),
  description text not null default '' check (char_length(description) <= 320),
  site_name text not null default '' check (char_length(site_name) <= 100),
  image_url text check (image_url is null or char_length(image_url) <= 2048),
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  created_at timestamptz not null default now(),
  primary key (organization_id, url_hash)
);
create index link_preview_cache_expiry_idx on public.link_preview_cache(expires_at);
create index link_preview_cache_image_idx on public.link_preview_cache(organization_id, image_url) where image_url is not null;

alter table public.link_preview_cache enable row level security;
revoke all on public.link_preview_cache from public, anon, authenticated;
grant all on public.link_preview_cache to service_role;

create table public.link_preview_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  request_count integer not null default 0 check (request_count between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_start)
);
alter table public.link_preview_usage enable row level security;
revoke all on public.link_preview_usage from public, anon, authenticated;

create or replace function public.consume_link_preview_quota(target_limit integer default 30)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  allowed boolean := false;
  utc_period date := (now() at time zone 'UTC')::date;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_limit is null or target_limit not between 1 and 100 then
    raise exception 'Invalid preview quota' using errcode = '22023';
  end if;

  insert into public.link_preview_usage(user_id, period_start, request_count)
  values (actor_id, utc_period, 1)
  on conflict (user_id, period_start)
  do update set
    request_count = public.link_preview_usage.request_count + 1,
    updated_at = now()
  where public.link_preview_usage.request_count < target_limit
  returning true into allowed;

  return coalesce(allowed, false);
end;
$$;

revoke all on function public.consume_link_preview_quota(integer) from public, anon;
grant execute on function public.consume_link_preview_quota(integer) to authenticated;
),
  requested_url text not null check (char_length(requested_url) between 1 and 2048),
  final_url text not null check (char_length(final_url) between 1 and 2048),
  title text not null default '' check (char_length(title) <= 180),
  description text not null default '' check (char_length(description) <= 320),
  site_name text not null default '' check (char_length(site_name) <= 100),
  image_url text check (image_url is null or char_length(image_url) <= 2048),
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index link_preview_cache_expiry_idx on public.link_preview_cache(expires_at);
create index link_preview_cache_image_idx on public.link_preview_cache(image_url) where image_url is not null;

alter table public.link_preview_cache enable row level security;
revoke all on public.link_preview_cache from anon, authenticated;
grant all on public.link_preview_cache to service_role;

create table public.link_preview_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  period_start date not null,
  request_count integer not null default 0 check (request_count between 0 and 100),
  updated_at timestamptz not null default now(),
  primary key (user_id, period_start)
);
alter table public.link_preview_usage enable row level security;
revoke all on public.link_preview_usage from anon, authenticated;

create or replace function public.consume_link_preview_quota(target_limit integer default 30)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  allowed boolean := false;
  utc_period date := (now() at time zone 'UTC')::date;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_limit is null or target_limit not between 1 and 100 then
    raise exception 'Invalid preview quota' using errcode = '22023';
  end if;

  insert into public.link_preview_usage(user_id, period_start, request_count)
  values (actor_id, utc_period, 1)
  on conflict (user_id, period_start)
  do update set
    request_count = public.link_preview_usage.request_count + 1,
    updated_at = now()
  where public.link_preview_usage.request_count < target_limit
  returning true into allowed;

  return coalesce(allowed, false);
end;
$$;

revoke all on function public.consume_link_preview_quota(integer) from public, anon;
grant execute on function public.consume_link_preview_quota(integer) to authenticated;
