alter table public.organization_workflow_runs
  drop constraint if exists organization_workflow_runs_trigger_type_check;
alter table public.organization_workflow_runs
  add constraint organization_workflow_runs_trigger_type_check
  check (trigger_type in ('manual','event','schedule','webhook'));

create table if not exists public.organization_workflow_webhook_endpoints (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  workflow_id uuid not null references public.organization_workflows(id) on delete cascade,
  trigger_node_id text not null check (length(trigger_node_id) between 1 and 160),
  secret_hash text not null check (secret_hash ~ '^[0-9a-f]{64}$'),
  is_enabled boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_used_at timestamptz,
  revoked_at timestamptz,
  unique(workflow_id, trigger_node_id)
);
create index if not exists organization_workflow_webhook_endpoints_org_idx
  on public.organization_workflow_webhook_endpoints(organization_id, workflow_id);

create table if not exists public.organization_workflow_webhook_deliveries (
  id uuid primary key default gen_random_uuid(),
  endpoint_id uuid not null references public.organization_workflow_webhook_endpoints(id) on delete cascade,
  idempotency_key text not null check (length(idempotency_key) between 8 and 128),
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  payload jsonb not null default '{}'::jsonb check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 65536),
  status text not null default 'received' check (status in ('received','accepted','failed')),
  workflow_run_id uuid references public.organization_workflow_runs(id) on delete set null,
  response_status integer check (response_status between 100 and 599),
  error_code text,
  created_at timestamptz not null default now(),
  unique(endpoint_id, idempotency_key)
);
create index if not exists organization_workflow_webhook_deliveries_recent_idx
  on public.organization_workflow_webhook_deliveries(endpoint_id, created_at desc);

alter table public.organization_workflow_webhook_endpoints enable row level security;
alter table public.organization_workflow_webhook_deliveries enable row level security;
revoke all on public.organization_workflow_webhook_endpoints from public, anon, authenticated;
revoke all on public.organization_workflow_webhook_deliveries from public, anon, authenticated;
grant all on public.organization_workflow_webhook_endpoints to service_role;
grant all on public.organization_workflow_webhook_deliveries to service_role;
