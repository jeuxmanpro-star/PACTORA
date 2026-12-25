-- PACTORA foundation: identity, organizations, memberships and audit trail.
-- Apply only to a fresh Supabase project after reviewing the deployment checklist.

create extension if not exists pgcrypto;

create table public.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  avatar_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint profiles_display_name_length check (display_name is null or char_length(display_name) <= 120)
);

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organizations_name_length check (char_length(name) between 2 and 160),
  constraint organizations_slug_format check (slug ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$')
);

create table public.organization_memberships (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null default 'member',
  status text not null default 'active',
  invited_by uuid references auth.users(id) on delete set null,
  joined_at timestamptz not null default now(),
  primary key (organization_id, user_id),
  constraint organization_memberships_role check (role in ('owner', 'admin', 'manager', 'member', 'viewer')),
  constraint organization_memberships_status check (status in ('invited', 'active', 'suspended'))
);

create index organization_memberships_user_idx
  on public.organization_memberships (user_id, status, organization_id);

create table public.audit_logs (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  actor_user_id uuid, -- immutable actor snapshot; intentionally not a cascading auth.users foreign key
  action text not null,
  entity_type text not null,
  entity_id uuid,
  metadata jsonb not null default '{}'::jsonb,
  request_id text,
  created_at timestamptz not null default now(),
  constraint audit_logs_action_length check (char_length(action) between 1 and 120),
  constraint audit_logs_entity_type_length check (char_length(entity_type) between 1 and 120),
  constraint audit_logs_metadata_object check (jsonb_typeof(metadata) = 'object')
);

create index audit_logs_org_created_idx
  on public.audit_logs (organization_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create trigger profiles_set_updated_at
before update on public.profiles
for each row execute function public.set_updated_at();

create trigger organizations_set_updated_at
before update on public.organizations
for each row execute function public.set_updated_at();

-- Create a minimal profile when a Supabase Auth account is created.
create or replace function public.handle_new_user_profile()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  candidate_name text;
begin
  candidate_name := nullif(left(trim(coalesce(
    new.raw_user_meta_data ->> 'full_name',
    new.raw_user_meta_data ->> 'name',
    ''
  )), 120), '');

  insert into public.profiles (user_id, display_name)
  values (new.id, candidate_name)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created_profile
after insert on auth.users
for each row execute function public.handle_new_user_profile();

-- SECURITY DEFINER helpers avoid recursive RLS evaluation on memberships.
create or replace function public.is_org_member(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.organization_memberships m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  );
$$;

create or replace function public.is_org_admin(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.organization_memberships m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin')
  );
$$;

revoke all on function public.is_org_member(uuid) from public;
revoke all on function public.is_org_admin(uuid) from public;
grant execute on function public.is_org_member(uuid) to authenticated;
grant execute on function public.is_org_admin(uuid) to authenticated;

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.audit_logs enable row level security;


-- Explicit API privileges complement row-level security policies.
grant select, insert, update on public.profiles to authenticated;
grant select on public.organizations to authenticated;
grant update (name, slug) on public.organizations to authenticated;
grant select on public.organization_memberships to authenticated;
grant select on public.audit_logs to authenticated;

create policy "profiles_select_self"
on public.profiles for select to authenticated
using (user_id = auth.uid());

create policy "profiles_insert_self"
on public.profiles for insert to authenticated
with check (user_id = auth.uid());

create policy "profiles_update_self"
on public.profiles for update to authenticated
using (user_id = auth.uid())
with check (user_id = auth.uid());

create policy "organizations_select_members"
on public.organizations for select to authenticated
using (public.is_org_member(id));

create policy "organizations_update_admins"
on public.organizations for update to authenticated
using (public.is_org_admin(id))
with check (public.is_org_admin(id));

create policy "memberships_select_org_members"
on public.organization_memberships for select to authenticated
using (public.is_org_member(organization_id));

create policy "audit_logs_select_org_admins"
on public.audit_logs for select to authenticated
using (public.is_org_admin(organization_id));

-- No client INSERT/UPDATE/DELETE policy exists for audit_logs: the event stream
-- is written by trusted server-side operations and is immutable to end users.

create or replace function public.create_organization(
  organization_name text,
  organization_slug text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  current_user_id uuid := auth.uid();
  new_organization_id uuid;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if organization_name is null or char_length(trim(organization_name)) not between 2 and 160 then
    raise exception 'Organization name must contain between 2 and 160 characters' using errcode = '22023';
  end if;

  if organization_slug is null or organization_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' then
    raise exception 'Invalid organization slug' using errcode = '22023';
  end if;

  insert into public.organizations (name, slug, created_by)
  values (trim(organization_name), organization_slug, current_user_id)
  returning id into new_organization_id;

  insert into public.organization_memberships (organization_id, user_id, role, status)
  values (new_organization_id, current_user_id, 'owner', 'active');

  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id)
  values (new_organization_id, current_user_id, 'organization.created', 'organization', new_organization_id);

  return new_organization_id;
end;
$$;

revoke all on function public.create_organization(text, text) from public;
grant execute on function public.create_organization(text, text) to authenticated;
