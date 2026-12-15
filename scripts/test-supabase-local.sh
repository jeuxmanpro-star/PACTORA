#!/usr/bin/env bash
set -euo pipefail

if ! command -v supabase >/dev/null 2>&1; then
  echo "Supabase CLI is required. Install it before running this test." >&2
  exit 1
fi

# This command resets the local Supabase database and reapplies repository migrations.
supabase db reset

# Supabase CLI emits shell assignments for the local API URL and anon key.
set -a
eval "$(supabase status -o env)"
set +a

: "${API_URL:?Supabase local API_URL was not returned}"
: "${ANON_KEY:?Supabase local ANON_KEY was not returned}"
: "${SERVICE_ROLE_KEY:?Supabase local SERVICE_ROLE_KEY was not returned}"

SUPABASE_URL="$API_URL" SUPABASE_ANON_KEY="$ANON_KEY" SUPABASE_SERVICE_ROLE_KEY="$SERVICE_ROLE_KEY" node scripts/supabase-local-smoke.mjs
