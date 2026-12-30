-- Supplier master records: commercial profile, onboarding state and operational coverage.
create table public.supplier_profiles (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  supplier_contact_id uuid not null,
  category text,
  website text,
  contact_person text,
  payment_terms text,
  preferred_currency varchar(3),
  delivery_zones text[] not null default '{}',
  status text not null default 'pending',
  certifications text[] not null default '{}',
  internal_notes text,
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  created_by uuid not null references auth.users(id) on delete restrict,
  updated_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint supplier_profiles_supplier_unique unique (supplier_contact_id),
  constraint supplier_profiles_org_supplier_fk foreign key (supplier_contact_id,organization_id)
    references public.business_contacts(id,organization_id) on delete restrict,
  constraint supplier_profiles_status check (status in ('pending','approved','on_hold')),
  constraint supplier_profiles_category check (category is null or char_length(trim(category)) between 2 and 100),
  constraint supplier_profiles_website check (website is null or (char_length(website)<=300 and website ~* '^https?://')),
  constraint supplier_profiles_contact_person check (contact_person is null or char_length(contact_person)<=180),
  constraint supplier_profiles_payment_terms check (payment_terms is null or char_length(payment_terms)<=500),
  constraint supplier_profiles_currency check (preferred_currency is null or preferred_currency ~ '^[A-Z]{3}$'),
  constraint supplier_profiles_zones check (cardinality(delivery_zones)<=50),
  constraint supplier_profiles_certifications check (cardinality(certifications)<=50),
  constraint supplier_profiles_notes check (internal_notes is null or char_length(internal_notes)<=3000),
  constraint supplier_profiles_review_pair check ((reviewed_by is null)=(reviewed_at is null))
);
create index supplier_profiles_org_status_idx on public.supplier_profiles(organization_id,status);
alter table public.supplier_profiles enable row level security;
grant select,insert,update on public.supplier_profiles to authenticated;
create policy "supplier_profiles_read_members" on public.supplier_profiles for select to authenticated
using (public.is_org_member(organization_id));
create policy "supplier_profiles_create_managers" on public.supplier_profiles for insert to authenticated
with check (public.can_manage_org(organization_id) and created_by=auth.uid() and updated_by=auth.uid()
  and exists(select 1 from public.business_contacts c where c.id=supplier_contact_id and c.organization_id=organization_id and c.kind in ('supplier','both') and c.archived_at is null));
create policy "supplier_profiles_update_managers" on public.supplier_profiles for update to authenticated
using (public.can_manage_org(organization_id))
with check (public.can_manage_org(organization_id) and updated_by=auth.uid()
  and exists(select 1 from public.business_contacts c where c.id=supplier_contact_id and c.organization_id=organization_id and c.kind in ('supplier','both') and c.archived_at is null));
create or replace function public.audit_supplier_profile_change()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(new.organization_id,auth.uid(),case when tg_op='INSERT' then 'supplier.profile_created' else 'supplier.profile_updated' end,
    'supplier_profile',new.id,jsonb_build_object('supplier_contact_id',new.supplier_contact_id,'status',new.status,'category',new.category));
  return new;
end; $$;
revoke all on function public.audit_supplier_profile_change() from public;
create trigger supplier_profiles_audit after insert or update on public.supplier_profiles
for each row execute function public.audit_supplier_profile_change();
