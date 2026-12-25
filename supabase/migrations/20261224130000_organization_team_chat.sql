create table if not exists public.organization_chat_channels (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 80),
  slug text not null check (slug ~ '^[a-z0-9-]{1,80}$'),
  description text not null default '' check (char_length(description) <= 240),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, slug)
);

create table if not exists public.organization_chat_messages (
  id uuid primary key default gen_random_uuid(),
  channel_id uuid not null references public.organization_chat_channels(id) on delete cascade,
  author_id uuid not null references auth.users(id) on delete restrict,
  body text not null check (char_length(body) between 1 and 8000),
  reply_to_id uuid references public.organization_chat_messages(id) on delete set null,
  edited_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists organization_chat_channels_org_idx
  on public.organization_chat_channels (organization_id, created_at);
create index if not exists organization_chat_messages_channel_created_idx
  on public.organization_chat_messages (channel_id, created_at desc);

alter table public.organization_chat_channels enable row level security;
alter table public.organization_chat_messages enable row level security;

drop policy if exists organization_chat_channels_member_select on public.organization_chat_channels;
create policy organization_chat_channels_member_select on public.organization_chat_channels
for select to authenticated using (exists (
  select 1 from public.organization_memberships m
  where m.organization_id = organization_chat_channels.organization_id
    and m.user_id = auth.uid() and m.status = 'active'
));

drop policy if exists organization_chat_channels_manager_insert on public.organization_chat_channels;
create policy organization_chat_channels_manager_insert on public.organization_chat_channels
for insert to authenticated with check (
  created_by = auth.uid() and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_chat_channels.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

drop policy if exists organization_chat_channels_admin_update on public.organization_chat_channels;
create policy organization_chat_channels_admin_update on public.organization_chat_channels
for update to authenticated using (exists (
  select 1 from public.organization_memberships m
  where m.organization_id = organization_chat_channels.organization_id
    and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner','admin')
)) with check (exists (
  select 1 from public.organization_memberships m
  where m.organization_id = organization_chat_channels.organization_id
    and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner','admin')
));

drop policy if exists organization_chat_messages_member_select on public.organization_chat_messages;
create policy organization_chat_messages_member_select on public.organization_chat_messages
for select to authenticated using (exists (
  select 1 from public.organization_chat_channels c
  join public.organization_memberships m on m.organization_id = c.organization_id
  where c.id = organization_chat_messages.channel_id
    and m.user_id = auth.uid() and m.status = 'active'
));

drop policy if exists organization_chat_messages_member_insert on public.organization_chat_messages;
create policy organization_chat_messages_member_insert on public.organization_chat_messages
for insert to authenticated with check (
  author_id = auth.uid() and exists (
    select 1 from public.organization_chat_channels c
    join public.organization_memberships m on m.organization_id = c.organization_id
    where c.id = organization_chat_messages.channel_id
      and m.user_id = auth.uid() and m.status = 'active'
  )
);

drop policy if exists organization_chat_messages_author_update on public.organization_chat_messages;
create policy organization_chat_messages_author_update on public.organization_chat_messages
for update to authenticated using (author_id = auth.uid() and exists (
  select 1 from public.organization_chat_channels c
  join public.organization_memberships m on m.organization_id = c.organization_id
  where c.id = organization_chat_messages.channel_id
    and m.user_id = auth.uid() and m.status = 'active'
)) with check (author_id = auth.uid());

drop policy if exists organization_chat_messages_author_delete on public.organization_chat_messages;
create policy organization_chat_messages_author_delete on public.organization_chat_messages
for delete to authenticated using (
  author_id = auth.uid() or exists (
    select 1 from public.organization_chat_channels c
    join public.organization_memberships m on m.organization_id = c.organization_id
    where c.id = organization_chat_messages.channel_id
      and m.user_id = auth.uid() and m.status = 'active' and m.role in ('owner','admin')
  )
);

grant select, insert, update on public.organization_chat_channels to authenticated;
grant select, insert, update, delete on public.organization_chat_messages to authenticated;

insert into public.organization_chat_channels (organization_id, name, slug, description)
select o.id, 'Général', 'general', 'Espace de discussion de toute l’organisation.'
from public.organizations o
where not exists (
  select 1 from public.organization_chat_channels c
  where c.organization_id = o.id and c.slug = 'general'
);

create or replace function public.create_default_organization_chat_channel()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
begin
  insert into public.organization_chat_channels (organization_id, name, slug, description)
  values (new.id, 'Général', 'general', 'Espace de discussion de toute l’organisation.')
  on conflict (organization_id, slug) do nothing;
  return new;
end;
$$;

drop trigger if exists organizations_default_chat_channel on public.organizations;
create trigger organizations_default_chat_channel
after insert on public.organizations
for each row execute function public.create_default_organization_chat_channel();
