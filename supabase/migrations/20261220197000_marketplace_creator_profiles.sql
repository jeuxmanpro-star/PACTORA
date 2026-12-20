create table if not exists public.marketplace_creator_profiles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references auth.users(id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) between 3 and 64),
  display_name text not null check (char_length(btrim(display_name)) between 2 and 80),
  bio text not null default '' check (char_length(bio) <= 1200),
  website_url text,
  is_published boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint marketplace_creator_profiles_website_check
    check (website_url is null or (website_url ~* '^https://' and char_length(website_url) <= 300))
);
create index if not exists marketplace_creator_profiles_published_idx
  on public.marketplace_creator_profiles(display_name) where is_published;
alter table public.marketplace_creator_profiles enable row level security;
revoke all on public.marketplace_creator_profiles from anon, authenticated;
grant select, insert, update on public.marketplace_creator_profiles to authenticated;
drop policy if exists marketplace_creator_profiles_read on public.marketplace_creator_profiles;
create policy marketplace_creator_profiles_read on public.marketplace_creator_profiles
  for select to authenticated using (is_published or user_id=auth.uid());
drop policy if exists marketplace_creator_profiles_insert on public.marketplace_creator_profiles;
create policy marketplace_creator_profiles_insert on public.marketplace_creator_profiles
  for insert to authenticated with check (user_id=auth.uid());
drop policy if exists marketplace_creator_profiles_update on public.marketplace_creator_profiles;
create policy marketplace_creator_profiles_update on public.marketplace_creator_profiles
  for update to authenticated using (user_id=auth.uid()) with check (user_id=auth.uid());
drop trigger if exists marketplace_creator_profiles_set_updated_at on public.marketplace_creator_profiles;
create trigger marketplace_creator_profiles_set_updated_at before update on public.marketplace_creator_profiles
  for each row execute function public.set_updated_at();
