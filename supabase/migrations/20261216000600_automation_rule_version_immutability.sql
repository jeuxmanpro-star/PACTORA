-- Rule versions are immutable snapshots. A correction always creates a new version.
create or replace function public.reject_automation_rule_version_mutation()
returns trigger
language plpgsql
set search_path = pg_catalog, public
as $$
begin
  raise exception 'Automation rule versions are immutable; create a new version instead'
    using errcode = '55000';
end;
$$;

revoke all on function public.reject_automation_rule_version_mutation()
from public, anon, authenticated, service_role;

drop trigger if exists automation_rule_versions_immutable on public.automation_rule_versions;
create trigger automation_rule_versions_immutable
before update or delete on public.automation_rule_versions
for each row execute function public.reject_automation_rule_version_mutation();
