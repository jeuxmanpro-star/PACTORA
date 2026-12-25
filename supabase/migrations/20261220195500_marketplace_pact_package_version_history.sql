create table if not exists public.marketplace_pact_package_versions (
  id uuid primary key default gen_random_uuid(),
  package_id uuid not null references public.marketplace_pact_packages(id) on delete cascade,
  version text not null,
  storage_path text not null unique,
  checksum_sha256 text not null,
  byte_size bigint not null,
  release_notes text not null default '',
  published_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique(package_id, version)
);
alter table public.marketplace_pact_package_versions
  drop constraint if exists marketplace_pact_package_versions_version_check;
alter table public.marketplace_pact_package_versions
  add constraint marketplace_pact_package_versions_version_check
  check (version ~ '^[0-9]+[.][0-9]+[.][0-9]+([+-][a-zA-Z0-9.-]+)?$');
alter table public.marketplace_pact_package_versions
  drop constraint if exists marketplace_pact_package_versions_checksum_sha256_check;
alter table public.marketplace_pact_package_versions
  add constraint marketplace_pact_package_versions_checksum_sha256_check
  check (checksum_sha256 ~ '^[a-f0-9]{64}$');
alter table public.marketplace_pact_package_versions
  drop constraint if exists marketplace_pact_package_versions_byte_size_check;
alter table public.marketplace_pact_package_versions
  add constraint marketplace_pact_package_versions_byte_size_check
  check (byte_size between 22 and 52428800);
alter table public.marketplace_pact_package_versions
  drop constraint if exists marketplace_pact_package_versions_release_notes_check;
alter table public.marketplace_pact_package_versions
  add constraint marketplace_pact_package_versions_release_notes_check
  check (char_length(release_notes) <= 2000);
create index if not exists marketplace_pact_package_versions_history_idx
  on public.marketplace_pact_package_versions(package_id, created_at desc);
alter table public.marketplace_pact_package_versions enable row level security;
revoke all on public.marketplace_pact_package_versions from anon, authenticated;
grant select, insert on public.marketplace_pact_package_versions to authenticated;
drop policy if exists marketplace_pact_package_versions_read on public.marketplace_pact_package_versions;
create policy marketplace_pact_package_versions_read
on public.marketplace_pact_package_versions for select to authenticated
using (exists (select 1 from public.marketplace_pact_packages p where p.id=package_id and (p.status='published' or public.is_org_member(p.publisher_organization_id))));
drop policy if exists marketplace_pact_package_versions_insert on public.marketplace_pact_package_versions;
create policy marketplace_pact_package_versions_insert
on public.marketplace_pact_package_versions for insert to authenticated
with check (published_by=auth.uid() and exists(select 1 from public.marketplace_pact_packages p where p.id=package_id and public.can_manage_org(p.publisher_organization_id)));
insert into public.marketplace_pact_package_versions(package_id,version,storage_path,checksum_sha256,byte_size,release_notes,published_by)
select id,version,storage_path,checksum_sha256,byte_size,'Version initiale',publisher_user_id
from public.marketplace_pact_packages on conflict(package_id,version) do nothing;

alter table public.marketplace_pact_packages drop constraint if exists marketplace_pact_packages_storage_path_scope;
alter table public.marketplace_pact_packages add constraint marketplace_pact_packages_storage_path_scope
check (storage_path like publisher_organization_id::text || '/' || id::text || '/%');

drop policy if exists marketplace_pact_package_read_published on storage.objects;
create policy marketplace_pact_package_read_published on storage.objects for select to authenticated
using (bucket_id='pactora-marketplace-pacts' and (
 exists(select 1 from public.marketplace_pact_packages p where p.storage_path=storage.objects.name and p.status='published')
 or exists(select 1 from public.marketplace_pact_package_versions v join public.marketplace_pact_packages p on p.id=v.package_id where v.storage_path=storage.objects.name and p.status='published')
));

create or replace function public.publish_marketplace_pact_version(
 p_package_id uuid,p_version text,p_storage_path text,p_checksum_sha256 text,p_byte_size bigint,p_release_notes text
) returns public.marketplace_pact_package_versions
language plpgsql security definer set search_path=public
as $$
declare v_package public.marketplace_pact_packages; v_result public.marketplace_pact_package_versions;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 select * into v_package from public.marketplace_pact_packages where id=p_package_id for update;
 if not found or not public.can_manage_org(v_package.publisher_organization_id) then raise exception 'Not authorized to publish this package'; end if;
 if p_version !~ '^[0-9]+[.][0-9]+[.][0-9]+([+-][a-zA-Z0-9.-]+)?$'
  or p_storage_path <> v_package.publisher_organization_id::text || '/' || v_package.id::text || '/' || p_version || '.pact'
  or p_checksum_sha256 !~ '^[a-f0-9]{64}$' or p_byte_size < 22 or p_byte_size > 52428800
  or char_length(coalesce(p_release_notes,'')) > 2000 then raise exception 'Invalid package version metadata'; end if;
 if exists(select 1 from public.marketplace_pact_package_versions where package_id=p_package_id and version=p_version) then raise exception 'This version already exists'; end if;
 insert into public.marketplace_pact_package_versions(package_id,version,storage_path,checksum_sha256,byte_size,release_notes,published_by)
 values(p_package_id,p_version,p_storage_path,p_checksum_sha256,p_byte_size,coalesce(p_release_notes,''),auth.uid()) returning * into v_result;
 update public.marketplace_pact_packages set version=p_version,storage_path=p_storage_path,checksum_sha256=p_checksum_sha256,byte_size=p_byte_size where id=p_package_id;
 return v_result;
end;
$$;
revoke all on function public.publish_marketplace_pact_version(uuid,text,text,text,bigint,text) from public,anon;
grant execute on function public.publish_marketplace_pact_version(uuid,text,text,text,bigint,text) to authenticated;
