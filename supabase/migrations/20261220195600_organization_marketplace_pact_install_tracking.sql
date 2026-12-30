create table if not exists public.organization_marketplace_pact_installs (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete cascade,
 package_id uuid not null references public.marketplace_pact_packages(id) on delete cascade,
 document_id uuid not null references public.documents(id) on delete cascade,
 installed_version text not null,
 installed_checksum_sha256 text not null check (installed_checksum_sha256 ~ '^[a-f0-9]{64}$'),
 installed_by uuid not null references auth.users(id) on delete restrict,
 installed_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 unique(document_id)
);
create index if not exists org_marketplace_pact_installs_lookup_idx
 on public.organization_marketplace_pact_installs(organization_id,package_id);
alter table public.organization_marketplace_pact_installs enable row level security;
revoke all on public.organization_marketplace_pact_installs from anon, authenticated;
grant select,insert,update on public.organization_marketplace_pact_installs to authenticated;
drop policy if exists organization_marketplace_pact_installs_read on public.organization_marketplace_pact_installs;
create policy organization_marketplace_pact_installs_read on public.organization_marketplace_pact_installs
 for select to authenticated using (public.is_org_member(organization_id));
drop policy if exists organization_marketplace_pact_installs_insert on public.organization_marketplace_pact_installs;
create policy organization_marketplace_pact_installs_insert on public.organization_marketplace_pact_installs
 for insert to authenticated with check (
 installed_by=auth.uid() and public.is_org_member(organization_id)
 and exists(select 1 from public.marketplace_pact_packages p where p.id=package_id and p.status='published')
 and exists(select 1 from public.documents d where d.id=document_id and d.organization_id=organization_id)
);
drop policy if exists organization_marketplace_pact_installs_update on public.organization_marketplace_pact_installs;
create policy organization_marketplace_pact_installs_update on public.organization_marketplace_pact_installs
 for update to authenticated using (public.is_org_member(organization_id) and installed_by=auth.uid())
 with check (public.is_org_member(organization_id) and installed_by=auth.uid());
