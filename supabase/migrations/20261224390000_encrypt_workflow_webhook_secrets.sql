alter table public.organization_workflow_webhook_endpoints
  add column if not exists secret_ciphertext text,
  add column if not exists secret_iv text,
  add column if not exists secret_tag text;
alter table public.organization_workflow_webhook_endpoints drop column if exists secret_hash;
alter table public.organization_workflow_webhook_endpoints
  alter column secret_ciphertext set not null,
  alter column secret_iv set not null,
  alter column secret_tag set not null;
alter table public.organization_workflow_webhook_endpoints
  add constraint organization_workflow_webhook_secret_ciphertext_check check (secret_ciphertext ~ '^[A-Za-z0-9+/]+={0,2}$'),
  add constraint organization_workflow_webhook_secret_iv_check check (secret_iv ~ '^[0-9a-f]{24}$'),
  add constraint organization_workflow_webhook_secret_tag_check check (secret_tag ~ '^[0-9a-f]{32}$');
alter table public.organization_workflow_runs drop constraint if exists organization_workflow_runs_event_payload_check;
alter table public.organization_workflow_runs add constraint organization_workflow_runs_event_payload_check
  check (jsonb_typeof(trigger_payload) = 'object' and pg_column_size(trigger_payload) <= 262144);
alter table public.organization_workflow_webhook_deliveries drop constraint if exists organization_workflow_webhook_deliveries_payload_check;
alter table public.organization_workflow_webhook_deliveries add constraint organization_workflow_webhook_deliveries_payload_check
  check (jsonb_typeof(payload) = 'object' and pg_column_size(payload) <= 262144);
