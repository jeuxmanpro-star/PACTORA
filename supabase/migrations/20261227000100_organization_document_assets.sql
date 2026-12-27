-- Private, organization-scoped brand assets for the PDF template studio.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'organization-brand-assets',
  'organization-brand-assets',
  false,
  8388608,
  array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']::text[]
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

create table if not exists public.organization_document_assets (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 120 and length(btrim(display_name)) > 0),
  category text not null check (category in ('logo', 'signature', 'stamp', 'background', 'other')),
  storage_path text not null unique,
  mime_type text not null check (mime_type in ('image/png', 'image/jpeg', 'image/webp', 'application/pdf')),
  size_bytes bigint not null check (size_bytes > 0 and size_bytes <= 8388608),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint organization_document_assets_storage_path_scope check (storage_path ~ ('^' || organization_id::text || '/[0-9a-f-]{36}[.](png|jpg|webp|pdf)
  constraint organization_document_assets_category_mime check ((category = 'background') = (mime_type = 'application/pdf'))
);

create index if not exists organization_document_assets_org_created_idx
  on public.organization_document_assets (organization_id, created_at desc);

alter table public.organization_document_assets enable row level security;
grant select, insert, delete on public.organization_document_assets to authenticated;
revoke update on public.organization_document_assets from authenticated;
grant update (display_name, category) on public.organization_document_assets to authenticated;

drop policy if exists "Members can read organization document assets" on public.organization_document_assets;
create policy "Members can read organization document assets"
on public.organization_document_assets for select to authenticated
using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);

drop policy if exists "Managers can add organization document assets" on public.organization_document_assets;
create policy "Managers can add organization document assets"
on public.organization_document_assets for insert to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);


drop policy if exists "Managers can update organization document assets" on public.organization_document_assets;
create policy "Managers can update organization document assets"
on public.organization_document_assets for update to authenticated
using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
)
with check (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);

drop policy if exists "Managers can delete organization document assets" on public.organization_document_assets;
create policy "Managers can delete organization document assets"
on public.organization_document_assets for delete to authenticated
using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);

drop policy if exists "Members can read private organization brand assets" on storage.objects;
create policy "Members can read private organization brand assets"
on storage.objects for select to authenticated
using (
  bucket_id = 'organization-brand-assets'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);

drop policy if exists "Managers can upload private organization brand assets" on storage.objects;
create policy "Managers can upload private organization brand assets"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'organization-brand-assets'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);

drop policy if exists "Managers can delete private organization brand assets" on storage.objects;
create policy "Managers can delete private organization brand assets"
on storage.objects for delete to authenticated
using (
  bucket_id = 'organization-brand-assets'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);
)),
  constraint organization_document_assets_category_mime check ((category = 'background') = (mime_type = 'application/pdf'))
);

create index if not exists organization_document_assets_org_created_idx
  on public.organization_document_assets (organization_id, created_at desc);

alter table public.organization_document_assets enable row level security;
grant select, insert, delete on public.organization_document_assets to authenticated;
revoke update on public.organization_document_assets from authenticated;
grant update (display_name, category) on public.organization_document_assets to authenticated;

drop policy if exists "Members can read organization document assets" on public.organization_document_assets;
create policy "Members can read organization document assets"
on public.organization_document_assets for select to authenticated
using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);

drop policy if exists "Managers can add organization document assets" on public.organization_document_assets;
create policy "Managers can add organization document assets"
on public.organization_document_assets for insert to authenticated
with check (
  created_by = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);


drop policy if exists "Managers can update organization document assets" on public.organization_document_assets;
create policy "Managers can update organization document assets"
on public.organization_document_assets for update to authenticated
using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
)
with check (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);

drop policy if exists "Managers can delete organization document assets" on public.organization_document_assets;
create policy "Managers can delete organization document assets"
on public.organization_document_assets for delete to authenticated
using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = organization_document_assets.organization_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);

drop policy if exists "Members can read private organization brand assets" on storage.objects;
create policy "Members can read private organization brand assets"
on storage.objects for select to authenticated
using (
  bucket_id = 'organization-brand-assets'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
  )
);

drop policy if exists "Managers can upload private organization brand assets" on storage.objects;
create policy "Managers can upload private organization brand assets"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'organization-brand-assets'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);

drop policy if exists "Managers can delete private organization brand assets" on storage.objects;
create policy "Managers can delete private organization brand assets"
on storage.objects for delete to authenticated
using (
  bucket_id = 'organization-brand-assets'
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id::text = (storage.foldername(name))[1]
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager')
  )
);
