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
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/platform-billing.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/platform-entitlements.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/link-preview.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/signatures.sql
psql -v ON_ERROR_STOP=1 -f scripts/db-integration/institutional-verification.sql
bash scripts/db-integration/test-link-preview-quota-concurrency.sh

bash scripts/db-integration/test-numbering-concurrency.sh
bash scripts/db-integration/test-expense-payment-concurrency.sh
