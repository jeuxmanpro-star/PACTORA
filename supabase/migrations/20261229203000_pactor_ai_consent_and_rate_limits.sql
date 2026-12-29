-- PACTOR-AI is disabled by default. An organization owner/admin must explicitly consent.
-- Quotas are enforced server-side; the quota mutation RPC is service_role-only.
create table if not exists public.organization_ai_settings (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  provider_enabled boolean not null default false,
  consent_version text,
  consented_at timestamptz,
  consented_by uuid,
  revoked_at timestamptz,
  revoked_by uuid,
  created_at timestamptz not null default pg_catalog.now(),
  updated_at timestamptz not null default pg_catalog.now(),
  constraint organization_ai_settings_enabled_requires_consent
    check (not provider_enabled or (consent_version is not null and consented_at is not null and consented_by is not null))
);
create table if not exists public.organization_ai_consent_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid not null,
  enabled boolean not null,
  consent_version text,
  created_at timestamptz not null default pg_catalog.now()
);
create index if not exists organization_ai_consent_events_org_created_idx on public.organization_ai_consent_events (organization_id, created_at desc);
create table if not exists public.organization_ai_user_rate_limits (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null default 1 check (request_count > 0),
  primary key (organization_id, user_id, window_started_at)
);
create index if not exists organization_ai_user_rate_limits_window_idx on public.organization_ai_user_rate_limits (window_started_at);
create table if not exists public.organization_ai_org_rate_limits (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null default 1 check (request_count > 0),
  primary key (organization_id, window_started_at)
);
create index if not exists organization_ai_org_rate_limits_window_idx on public.organization_ai_org_rate_limits (window_started_at);

alter table public.organization_ai_settings enable row level security;
alter table public.organization_ai_consent_events enable row level security;
alter table public.organization_ai_user_rate_limits enable row level security;
alter table public.organization_ai_org_rate_limits enable row level security;
revoke all on table public.organization_ai_settings from public, anon, authenticated, service_role;
revoke all on table public.organization_ai_consent_events from public, anon, authenticated, service_role;
revoke all on table public.organization_ai_user_rate_limits from public, anon, authenticated, service_role;
revoke all on table public.organization_ai_org_rate_limits from public, anon, authenticated, service_role;

create or replace function public.get_organization_ai_settings(p_organization_id uuid, p_required_consent_version text)
returns table (provider_enabled boolean)
language plpgsql security definer set search_path = ''
as $function$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null or p_organization_id is null then raise exception 'Organization access required' using errcode = '42501'; end if;
  if p_required_consent_version is distinct from '2026-12-29-v1' then raise exception 'Unsupported PACTOR-AI consent version' using errcode = '22023'; end if;
  if not exists (select 1 from public.organization_memberships m where m.organization_id = p_organization_id and m.user_id = v_user_id and m.status = 'active') then
    raise exception 'Organization access denied' using errcode = '42501';
  end if;
  return query select coalesce(s.provider_enabled and s.consent_version = p_required_consent_version, false)
  from (values (1)) as seed(dummy) left join public.organization_ai_settings s on s.organization_id = p_organization_id;
end;
$function$;

create or replace function public.set_organization_ai_consent(p_organization_id uuid, p_enabled boolean, p_consent_version text)
returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare v_user_id uuid := auth.uid();
begin
  if v_user_id is null or p_organization_id is null or p_enabled is null then raise exception 'Organization and consent state are required' using errcode = '22023'; end if;
  if p_enabled and p_consent_version is distinct from '2026-12-29-v1' then raise exception 'Current PACTOR-AI consent text is required' using errcode = '22023'; end if;
  if not exists (select 1 from public.organization_memberships m where m.organization_id = p_organization_id and m.user_id = v_user_id and m.status = 'active' and m.role in ('owner', 'admin')) then
    raise exception 'Only an active organization owner or admin can change PACTOR-AI consent' using errcode = '42501';
  end if;
  insert into public.organization_ai_settings (organization_id, provider_enabled, consent_version, consented_at, consented_by, revoked_at, revoked_by)
  values (p_organization_id, p_enabled, case when p_enabled then p_consent_version else null end,
    case when p_enabled then pg_catalog.now() else null end, case when p_enabled then v_user_id else null end,
    case when p_enabled then null else pg_catalog.now() end, case when p_enabled then null else v_user_id end)
  on conflict (organization_id) do update
  set provider_enabled = excluded.provider_enabled,
      consent_version = case when excluded.provider_enabled then excluded.consent_version else public.organization_ai_settings.consent_version end,
      consented_at = case when excluded.provider_enabled then excluded.consented_at else public.organization_ai_settings.consented_at end,
      consented_by = case when excluded.provider_enabled then excluded.consented_by else public.organization_ai_settings.consented_by end,
      revoked_at = case when excluded.provider_enabled then null else excluded.revoked_at end,
      revoked_by = case when excluded.provider_enabled then null else excluded.revoked_by end,
      updated_at = pg_catalog.now();
  insert into public.organization_ai_consent_events (organization_id, actor_user_id, enabled, consent_version)
  values (p_organization_id, v_user_id, p_enabled, p_consent_version);
  return p_enabled;
end;
$function$;

create or replace function public.consume_organization_ai_request_quota(p_organization_id uuid, p_user_id uuid)
returns table (allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_now timestamptz := pg_catalog.clock_timestamp();
  v_user_window timestamptz;
  v_org_window timestamptz;
  v_user_count integer;
  v_org_count integer;
  v_user_retry integer;
  v_org_retry integer;
begin
  if p_organization_id is null or p_user_id is null then raise exception 'Organization and user are required' using errcode = '22023'; end if;
  if not exists (select 1 from public.organization_memberships m where m.organization_id = p_organization_id and m.user_id = p_user_id and m.status = 'active') then
    raise exception 'Active organization membership required' using errcode = '42501';
  end if;
  if not exists (select 1 from public.organization_ai_settings s where s.organization_id = p_organization_id and s.provider_enabled and s.consent_version = '2026-12-29-v1') then
    raise exception 'PACTOR-AI is not enabled for this organization' using errcode = '42501';
  end if;
  v_user_window := pg_catalog.to_timestamp((pg_catalog.floor(extract(epoch from v_now) / 600) * 600)::double precision);
  v_org_window := pg_catalog.to_timestamp((pg_catalog.floor(extract(epoch from v_now) / 3600) * 3600)::double precision);
  insert into public.organization_ai_user_rate_limits (organization_id, user_id, window_started_at, request_count)
  values (p_organization_id, p_user_id, v_user_window, 1)
  on conflict (organization_id, user_id, window_started_at) do update
  set request_count = public.organization_ai_user_rate_limits.request_count + 1
  returning request_count into v_user_count;
  insert into public.organization_ai_org_rate_limits (organization_id, window_started_at, request_count)
  values (p_organization_id, v_org_window, 1)
  on conflict (organization_id, window_started_at) do update
  set request_count = public.organization_ai_org_rate_limits.request_count + 1
  returning request_count into v_org_count;
  v_user_retry := greatest(1, pg_catalog.ceil(extract(epoch from (v_user_window + interval '10 minutes' - v_now)))::integer);
  v_org_retry := greatest(1, pg_catalog.ceil(extract(epoch from (v_org_window + interval '1 hour' - v_now)))::integer);
  delete from public.organization_ai_user_rate_limits where window_started_at < v_now - interval '2 days';
  delete from public.organization_ai_org_rate_limits where window_started_at < v_now - interval '2 days';
  return query select v_user_count <= 10 and v_org_count <= 100,
    greatest(0, least(10 - v_user_count, 100 - v_org_count)),
    case when v_org_count > 100 then v_org_retry else v_user_retry end;
end;
$function$;

create or replace function public.get_pactor_ai_workspace_snapshot(p_organization_id uuid, p_currency text, p_from date, p_to date)
returns jsonb
language plpgsql security invoker set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid := auth.uid();
  v_sales_count bigint;
  v_expenses_count bigint;
  v_sales_sample jsonb;
  v_expenses_sample jsonb;
  v_sales_total text;
  v_expenses_total text;
begin
  if v_user_id is null or p_organization_id is null then raise exception 'Organization access required' using errcode = '42501'; end if;
  if p_currency is null or p_currency !~ '^[A-Z]{3}$' or p_from is null or p_to is null or p_from > p_to or p_to - p_from > 366 then
    raise exception 'Invalid PACTOR-AI snapshot range or currency' using errcode = '22023';
  end if;
  if not exists (select 1 from public.organization_memberships m where m.organization_id = p_organization_id and m.user_id = v_user_id and m.status = 'active') then
    raise exception 'Organization access denied' using errcode = '42501';
  end if;
  select count(*) into v_sales_count from public.sales_documents s where s.organization_id = p_organization_id and s.currency = p_currency and s.issue_date between p_from and p_to and s.status not in ('draft', 'void');
  select coalesce(jsonb_agg(jsonb_build_object('number', sample.document_number, 'type', sample.document_type, 'status', sample.status, 'date', sample.issue_date, 'amountMinor', sample.total_minor::text, 'currency', sample.currency) order by sample.issue_date desc, sample.id desc), '[]'::jsonb)
  into v_sales_sample
  from (select s.id, s.document_number, s.document_type, s.status, s.issue_date, s.total_minor, s.currency from public.sales_documents s
    where s.organization_id = p_organization_id and s.currency = p_currency and s.issue_date between p_from and p_to and s.status not in ('draft', 'void')
    order by s.issue_date desc, s.id desc limit 40) sample;
  select coalesce(sum(sample.total_minor), 0)::text into v_sales_total
  from (select s.total_minor from public.sales_documents s where s.organization_id = p_organization_id and s.currency = p_currency and s.issue_date between p_from and p_to and s.status not in ('draft', 'void') order by s.issue_date desc, s.id desc limit 40) sample;
  select count(*) into v_expenses_count from public.expenses e where e.organization_id = p_organization_id and e.currency = p_currency and e.archived_at is null and e.issue_date between p_from and p_to and e.status not in ('draft', 'void');
  select coalesce(jsonb_agg(jsonb_build_object('number', sample.expense_number, 'category', sample.category, 'status', sample.status, 'date', sample.issue_date, 'amountMinor', sample.total_minor::text, 'currency', sample.currency) order by sample.issue_date desc, sample.id desc), '[]'::jsonb)
  into v_expenses_sample
  from (select e.id, e.expense_number, e.category, e.status, e.issue_date, e.total_minor, e.currency from public.expenses e
    where e.organization_id = p_organization_id and e.currency = p_currency and e.archived_at is null and e.issue_date between p_from and p_to and e.status not in ('draft', 'void')
    order by e.issue_date desc, e.id desc limit 40) sample;
  select coalesce(sum(sample.total_minor), 0)::text into v_expenses_total
  from (select e.total_minor from public.expenses e where e.organization_id = p_organization_id and e.currency = p_currency and e.archived_at is null and e.issue_date between p_from and p_to and e.status not in ('draft', 'void') order by e.issue_date desc, e.id desc limit 40) sample;
  return jsonb_build_object(
    'currency', p_currency, 'period', jsonb_build_object('from', p_from, 'to', p_to),
    'sales', jsonb_build_object('periodRecordCount', v_sales_count, 'sampleLimit', 40, 'sampledRecordCount', jsonb_array_length(v_sales_sample), 'sampledTotalMinor', v_sales_total, 'recentDocuments', v_sales_sample),
    'expenses', jsonb_build_object('periodRecordCount', v_expenses_count, 'sampleLimit', 40, 'sampledRecordCount', jsonb_array_length(v_expenses_sample), 'sampledTotalMinor', v_expenses_total, 'recentExpenses', v_expenses_sample),
    'note', 'Counts are exact for the requested period and currency. sampledTotalMinor is only the sum of up to 40 most recent rows, not an exhaustive period total. Other currencies are excluded. These values are not bank balances or confirmed receipts.'
  );
end;
$function$;

revoke all on function public.get_organization_ai_settings(uuid, text) from public, anon, authenticated;
grant execute on function public.get_organization_ai_settings(uuid, text) to authenticated;
revoke all on function public.set_organization_ai_consent(uuid, boolean, text) from public, anon, authenticated;
grant execute on function public.set_organization_ai_consent(uuid, boolean, text) to authenticated;
revoke all on function public.consume_organization_ai_request_quota(uuid, uuid) from public, anon, authenticated;
grant execute on function public.consume_organization_ai_request_quota(uuid, uuid) to service_role;
revoke all on function public.get_pactor_ai_workspace_snapshot(uuid, text, date, date) from public, anon, authenticated;
grant execute on function public.get_pactor_ai_workspace_snapshot(uuid, text, date, date) to authenticated;
