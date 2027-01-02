#!/usr/bin/env bash
set -euo pipefail

: "${PGHOST:=127.0.0.1}"
: "${PGPORT:=5432}"
: "${PGUSER:=postgres}"
: "${PGPASSWORD:=postgres}"
: "${PGDATABASE:=postgres}"
export PGHOST PGPORT PGUSER PGPASSWORD PGDATABASE

psql -v ON_ERROR_STOP=1 -f scripts/db-integration/bootstrap.sql

while IFS= read -r migration; do
  echo "Applying ${migration}"
  psql -v ON_ERROR_STOP=1 -f "${migration}"
done < <(find supabase/migrations -maxdepth 1 -type f -name '*.sql' | sort)

psql -v ON_ERROR_STOP=1 -f scripts/db-integration/assertions.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/cash-account-balance-tenant-guard.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/accounting-completion.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/developer-api-security.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/public-definer-allowlist.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/organization-ai-guardrails.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/developer-api-behavior.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/payment-receipts.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/sales-payment-idempotency.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/pispi-invoice-reconciliation-security.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/payment-receipt-sharing.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/platform-billing.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/platform-entitlements.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/marketplace-payout-cancellation.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/task-notifications-and-schedules.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/workflow-schedule-batch.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/workflow-webhooks.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/document-assets.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/storage-policy-catalog.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/document-template-versions.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/generated-document-archive.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/document-version-restore.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/signature-evidence.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/supplier-rfq-storage-security.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/marketplace-report-review-scope.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/internal-sequence-access.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/profile-read-policy.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/tenant-reference-scope.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/rls-no-policy-access.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/rls-initplan-performance.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/organization-feedback.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/dashboard-monthly-activity.sql

bash scripts/db-integration/test-numbering-concurrency.sh
bash scripts/db-integration/test-payment-receipt-concurrency.sh
bash scripts/db-integration/test-sales-payment-idempotency-concurrency.sh
bash scripts/db-integration/test-expense-payment-concurrency.sh
