-- PACTORA forms protection + developer platform foundation.
-- Apply with the normal Supabase migration workflow before enabling the public API.
create table if not exists public.organization_form_rate_limits (
  form_id uuid not null references public.organization_forms(id) on delete cascade,
  fingerprint_hash text not null check (fingerprint_hash ~ '^[a-f0-9]{64}$'),
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (form_id, fingerprint_hash, window_started_at)
);
create index if not exists organization_form_rate_limits_window_idx
  on public.organization_form_rate_limits (window_started_at);

alter table public.organization_form_rate_limits enable row level security;
revoke all on public.organization_form_rate_limits from public, anon, authenticated;

create or replace function public.consume_public_form_submission_limit(
  p_slug text,
  p_fingerprint_hash text,
  p_limit integer default 5,
  p_window_seconds integer default 900
) returns boolean
language plpgsql security definer
set search_path = pg_catalog, public
as $function$
declare
  v_form_id uuid;
  v_window timestamptz;
  v_count integer;
begin
  if p_slug !~ '^[a-f0-9]{36}$'
    or p_fingerprint_hash !~ '^[a-f0-9]{64}$'
    or p_limit < 1 or p_limit > 20
    or p_window_seconds < 60 or p_window_seconds > 86400 then
    return false;
  end if;
  select id into v_form_id from public.organization_forms
    where public_slug = p_slug and status = 'published' limit 1;
  if v_form_id is null then return false; end if;
  v_window := to_timestamp(floor(extract(epoch from clock_timestamp()) / p_window_seconds) * p_window_seconds);
  insert into public.organization_form_rate_limits(form_id, fingerprint_hash, window_started_at, request_count)
  values (v_form_id, p_fingerprint_hash, v_window, 1)
  on conflict (form_id, fingerprint_hash, window_started_at)
  do update set request_count = public.organization_form_rate_limits.request_count + 1
  returning request_count into v_count;
  delete from public.organization_form_rate_limits
    where window_started_at < clock_timestamp() - interval '2 days';
  return v_count <= p_limit;
end;
$function$;
revoke all on function public.consume_public_form_submission_limit(text,text,integer,integer) from public;
grant execute on function public.consume_public_form_submission_limit(text,text,integer,integer) to anon, authenticated;

-- API credentials are stored as hashes only. The raw secret is shown once at creation.
create table if not exists public.organization_api_keys (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  key_prefix text not null check (char_length(key_prefix) between 8 and 24),
  secret_hash text not null unique check (secret_hash ~ '^[a-f0-9]{64}$'),
  permissions text[] not null default '{}',
  last_used_at timestamptz,
  expires_at timestamptz,
  revoked_at timestamptz,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  constraint organization_api_keys_permissions check (
    permissions <@ array['documents:read','documents:write','contacts:read','contacts:write','forms:read','forms:write','events:read']::text[]
  )
);
create index if not exists organization_api_keys_org_idx
  on public.organization_api_keys(organization_id, created_at desc);
alter table public.organization_api_keys enable row level security;
revoke all on public.organization_api_keys from public, anon, authenticated;

create table if not exists public.organization_webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 100),
  endpoint_url text not null check (endpoint_url ~ '^https://'),
  secret_hash text not null check (secret_hash ~ '^[a-f0-9]{64}$'),
  secret_ciphertext text,
  subscribed_events text[] not null default '{}',
  is_active boolean not null default true,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_webhook_events check (
    subscribed_events <@ array['form.response.created','document.created','document.issued','payment.recorded','contract.updated']::text[]
  )
);
create index if not exists organization_webhook_endpoints_org_idx
  on public.organization_webhook_endpoints(organization_id, created_at desc);
alter table public.organization_webhook_endpoints enable row level security;
revoke all on public.organization_webhook_endpoints from public, anon, authenticated;

create table if not exists public.organization_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  endpoint_id uuid not null references public.organization_webhook_endpoints(id) on delete cascade,
  event_type text not null,
  payload jsonb not null,
  status text not null default 'pending' check (status in ('pending','delivered','failed','abandoned')),
  attempt_count integer not null default 0 check (attempt_count between 0 and 20),
  next_attempt_at timestamptz not null default now(),
  last_status_code integer,
  last_error text,
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);
create index if not exists organization_webhook_deliveries_due_idx
  on public.organization_webhook_deliveries(status, next_attempt_at);
alter table public.organization_webhook_deliveries enable row level security;
revoke all on public.organization_webhook_deliveries from public, anon, authenticated;

create table if not exists public.organization_api_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  actor_user_id uuid references auth.users(id),
  api_key_id uuid references public.organization_api_keys(id) on delete set null,
  event_type text not null check (char_length(event_type) between 1 and 120),
  resource_type text,
  resource_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);
create index if not exists organization_api_events_org_date_idx
  on public.organization_api_events(organization_id, created_at desc);
alter table public.organization_api_events enable row level security;
revoke all on public.organization_api_events from public, anon, authenticated;
