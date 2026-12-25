grant all on public.marketplace_moderators to service_role;
drop trigger if exists marketplace_pact_reports_set_updated_at on public.marketplace_pact_reports;
create trigger marketplace_pact_reports_set_updated_at before update on public.marketplace_pact_reports
for each row execute function public.set_updated_at();