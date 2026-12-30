create table if not exists public.marketplace_pact_reviews (
 id uuid primary key default gen_random_uuid(),
 package_id uuid not null references public.marketplace_pact_packages(id) on delete cascade,
 reviewer_user_id uuid not null references auth.users(id) on delete cascade,
 rating smallint not null check(rating between 1 and 5),
 title text not null check(char_length(btrim(title)) between 3 and 100),
 body text not null check(char_length(btrim(body)) between 10 and 1200),
 status text not null default 'published' check(status in ('published','hidden')),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(package_id,reviewer_user_id)
);
create index if not exists marketplace_pact_reviews_package_idx on public.marketplace_pact_reviews(package_id,created_at desc) where status='published';
alter table public.marketplace_pact_reviews enable row level security;
revoke all on public.marketplace_pact_reviews from anon,authenticated;
grant select,insert,update on public.marketplace_pact_reviews to authenticated;
drop policy if exists marketplace_pact_reviews_read on public.marketplace_pact_reviews;
create policy marketplace_pact_reviews_read on public.marketplace_pact_reviews for select to authenticated using(status='published' or reviewer_user_id=auth.uid());
drop policy if exists marketplace_pact_reviews_insert on public.marketplace_pact_reviews;
create policy marketplace_pact_reviews_insert on public.marketplace_pact_reviews for insert to authenticated with check(reviewer_user_id=auth.uid() and exists(select 1 from public.marketplace_pact_packages p where p.id=package_id and p.status='published' and p.publisher_user_id<>auth.uid()));
drop policy if exists marketplace_pact_reviews_update on public.marketplace_pact_reviews;
create policy marketplace_pact_reviews_update on public.marketplace_pact_reviews for update to authenticated using(reviewer_user_id=auth.uid()) with check(reviewer_user_id=auth.uid());
drop trigger if exists marketplace_pact_reviews_set_updated_at on public.marketplace_pact_reviews;
create trigger marketplace_pact_reviews_set_updated_at before update on public.marketplace_pact_reviews for each row execute function public.set_updated_at();

create table if not exists public.marketplace_pact_favorites (
 package_id uuid not null references public.marketplace_pact_packages(id) on delete cascade,
 user_id uuid not null references auth.users(id) on delete cascade,
 created_at timestamptz not null default now(),
 primary key(package_id,user_id)
);
create index if not exists marketplace_pact_favorites_user_idx on public.marketplace_pact_favorites(user_id,created_at desc);
alter table public.marketplace_pact_favorites enable row level security;
revoke all on public.marketplace_pact_favorites from anon,authenticated;
grant select,insert,delete on public.marketplace_pact_favorites to authenticated;
drop policy if exists marketplace_pact_favorites_read on public.marketplace_pact_favorites;
create policy marketplace_pact_favorites_read on public.marketplace_pact_favorites for select to authenticated using(user_id=auth.uid());
drop policy if exists marketplace_pact_favorites_insert on public.marketplace_pact_favorites;
create policy marketplace_pact_favorites_insert on public.marketplace_pact_favorites for insert to authenticated with check(user_id=auth.uid() and exists(select 1 from public.marketplace_pact_packages p where p.id=package_id and p.status='published'));
drop policy if exists marketplace_pact_favorites_delete on public.marketplace_pact_favorites;
create policy marketplace_pact_favorites_delete on public.marketplace_pact_favorites for delete to authenticated using(user_id=auth.uid());