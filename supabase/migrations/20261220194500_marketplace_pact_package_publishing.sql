create table if not exists public.marketplace_pact_packages (
  id uuid primary key default gen_random_uuid(),
  publisher_organization_id uuid not null references public.organizations(id) on delete cascade,
  publisher_user_id uuid not null references auth.users(id) on delete restrict,
  creator_name text not null check (char_length(btrim(creator_name)) between 2 and 80),
  title text not null check (char_length(btrim(title)) between 3 and 120),
  description text not null check (char_length(btrim(description)) between 20 and 2000),
  category text not null check (category in ('document_template','stamp_pack','signature_pack','brand_kit','business_pack','education_pack','other')),
  version text not null default '1.0.0' check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+([+-][a-zA-Z0-9.-]+)?$'),
  license text not null check (license in ('CC0-1.0','CC-BY-4.0','CC-BY-SA-4.0','MIT','Apache-2.0','proprietary')),
  storage_path text not null unique,
  checksum_sha256 text not null check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  byte_size bigint not null check (byte_size between 22 and 52428800),
  download_count bigint not null default 0 check (download_count >= 0),
  status text not null default 'published' check (status in ('published','unlisted','archived')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  published_at timestamptz not null default now()
);

create index if not exists marketplace_pact_packages_published_idx
  on public.marketplace_pact_packages (published_at desc)
  where status = 'published';
create index if not exists marketplace_pact_packages_category_idx
  on public.marketplace_pact_packages (category, published_at desc)
  where status = 'published';

alter table public.marketplace_pact_packages enable row level security;
revoke all on public.marketplace_pact_packages from anon, authenticated;
grant select, insert, update on public.marketplace_pact_packages to authenticated;

create policy marketplace_pact_packages_read_published
on public.marketplace_pact_packages for select to authenticated
using (status = 'published' or public.is_org_member(publisher_organization_id));

create policy marketplace_pact_packages_publish_managers
on public.marketplace_pact_packages for insert to authenticated
with check (
  publisher_user_id = auth.uid()
  and public.can_manage_org(publisher_organization_id)
);

create policy marketplace_pact_packages_update_managers
on public.marketplace_pact_packages for update to authenticated
using (public.can_manage_org(publisher_organization_id))
with check (public.can_manage_org(publisher_organization_id));

create trigger marketplace_pact_packages_set_updated_at
before update on public.marketplace_pact_packages
for each row execute function public.set_updated_at();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pactora-marketplace-pacts', 'pactora-marketplace-pacts', false, 52428800,
  array['application/vnd.pactora.document','application/zip'])
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy marketplace_pact_package_upload_managers
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-marketplace-pacts'
  and case
    when (storage.foldername(name))[1] ~* '^[0-9a-f-]{36}$'
    then public.can_manage_org(((storage.foldername(name))[1])::uuid)
    else false
  end
);

create policy marketplace_pact_package_read_published
on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-marketplace-pacts'
  and exists (
    select 1 from public.marketplace_pact_packages p
    where p.storage_path = storage.objects.name and p.status = 'published'
  )
);

create or replace function public.increment_marketplace_pact_download(p_package_id uuid)
returns bigint
language plpgsql
security definer
set search_path = public
as $$
declare v_count bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  update public.marketplace_pact_packages
    set download_count = download_count + 1
    where id = p_package_id and status = 'published'
    returning download_count into v_count;
  if v_count is null then raise exception 'Published package not found'; end if;
  return v_count;
end;
$$;
revoke all on function public.increment_marketplace_pact_download(uuid) from public, anon;
grant execute on function public.increment_marketplace_pact_download(uuid) to authenticated;
