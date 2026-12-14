#!/usr/bin/env bash
set -euo pipefail

tmp_dir="$(mktemp -d)"
trap 'rm -rf "$tmp_dir"' EXIT

consume_quota() {
  psql -v ON_ERROR_STOP=1 -Atq <<'SQL' | tail -n1
set role authenticated;
select set_config('request.jwt.claim.sub', '80000000-0000-4000-8000-000000000008', false);
select set_config('request.jwt.claims', '{"sub":"80000000-0000-4000-8000-000000000008","email":"preview-race@example.test"}', false);
select public.consume_link_preview_quota(20, 'metadata');
SQL
}

for index in $(seq 1 40); do
  (
    result="$(consume_quota)"
    if [[ "$result" == "t" ]]; then
      echo "allowed" >"$tmp_dir/$index.result"
    elif [[ "$result" == "f" ]]; then
      echo "blocked" >"$tmp_dir/$index.result"
    else
      echo "Unexpected quota result: $result" >&2
      exit 1
    fi
  ) &
done
wait

allowed="$(grep -l '^allowed$' "$tmp_dir"/*.result | wc -l | tr -d ' ')"
blocked="$(grep -l '^blocked$' "$tmp_dir"/*.result | wc -l | tr -d ' ')"
if [[ "$allowed" -ne 20 || "$blocked" -ne 20 ]]; then
  echo "Expected 20 accepted and 20 blocked concurrent requests; got $allowed accepted and $blocked blocked." >&2
  exit 1
fi

psql -v ON_ERROR_STOP=1 <<'SQL'
select 1 / case when count(*) = 1 and min(request_count) = 20
  then 1 else 0 end
from public.link_preview_usage
where user_id = '80000000-0000-4000-8000-000000000008'
  and period_start = timezone('UTC', now())::date
  and action_type = 'metadata';
SQL

echo "Concurrent link-preview quota assertions passed (20 accepted, 20 blocked)."
