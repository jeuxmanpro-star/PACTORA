revoke update, delete on public.marketplace_pact_packages from authenticated;
drop policy if exists marketplace_pact_packages_update_managers on public.marketplace_pact_packages;
