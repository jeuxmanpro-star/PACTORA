alter table public.organization_workflow_webhook_endpoints
  add column if not exists secret_ciphertext text,
  add column if not exists secret_iv text,
  add column if not exists secret_tag text;
-- Existing endpoints only have a one-way hash, so their original secret cannot be recovered.
-- Revoke them and fill non-decryptable placeholders before enforcing NOT NULL. Owners can
-- provision a fresh encrypted secret through the endpoint manager after this migration.
update public.organization_workflow_webhook_endpoints
set is_enabled = false,
    revoked_at = coalesce(revoked_at, now()),
    secret_ciphertext = coalesce(secret_ciphertext, 'AA=='),
    secret_iv = coalesce(secret_iv, '000000000000000000000000'),
    secret_tag = coalesce(secret_tag, '00000000000000000000000000000000')
where secret_ciphertext is null or secret_iv is null or secret_tag is null;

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
