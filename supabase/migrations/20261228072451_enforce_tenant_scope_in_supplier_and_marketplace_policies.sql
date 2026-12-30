-- Enforce tenant equality when policies attach organization-owned documents
-- and supplier contacts. The previous self-comparisons were tautologies.
alter policy organization_marketplace_pact_installs_insert
on public.organization_marketplace_pact_installs
with check (
  installed_by = (select auth.uid())
  and is_org_member(organization_id)
  and exists (
    select 1
    from public.marketplace_pact_packages p
    where p.id = organization_marketplace_pact_installs.package_id
      and p.status = 'published'
  )
  and exists (
    select 1
    from public.documents d
    where d.id = organization_marketplace_pact_installs.document_id
      and d.organization_id = organization_marketplace_pact_installs.organization_id
  )
);

alter policy supplier_item_offers_insert
on public.supplier_item_offers
with check (
  can_edit_org(organization_id)
  and created_by = (select auth.uid())
  and updated_by = (select auth.uid())
  and exists (
    select 1
    from public.business_contacts c
    where c.id = supplier_item_offers.supplier_contact_id
      and c.organization_id = supplier_item_offers.organization_id
      and c.kind = any (array['supplier'::text, 'both'::text])
      and c.archived_at is null
  )
);

alter policy supplier_profiles_create_managers
on public.supplier_profiles
with check (
  can_manage_org(organization_id)
  and created_by = (select auth.uid())
  and updated_by = (select auth.uid())
  and exists (
    select 1
    from public.business_contacts c
    where c.id = supplier_profiles.supplier_contact_id
      and c.organization_id = supplier_profiles.organization_id
      and c.kind = any (array['supplier'::text, 'both'::text])
      and c.archived_at is null
  )
);

alter policy supplier_profiles_update_managers
on public.supplier_profiles
with check (
  can_manage_org(organization_id)
  and updated_by = (select auth.uid())
  and exists (
    select 1
    from public.business_contacts c
    where c.id = supplier_profiles.supplier_contact_id
      and c.organization_id = supplier_profiles.organization_id
      and c.kind = any (array['supplier'::text, 'both'::text])
      and c.archived_at is null
  )
);
