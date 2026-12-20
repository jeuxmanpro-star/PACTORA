alter table public.marketplace_pact_packages
  add constraint marketplace_pact_packages_storage_path_scope
  check (storage_path = publisher_organization_id::text || '/' || id::text || '.pact');
