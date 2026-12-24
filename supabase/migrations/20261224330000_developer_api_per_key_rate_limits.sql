-- Per-key fixed-window API quota. A single atomic upsert serializes concurrent requests.
create table if not exists public.organization_api_rate_limits (
  api_key_id uuid not null references public.organization_api_keys(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count > 0),
  primary key (api_key_id, window_started_at)
);
create index if not exists organization_api_rate_limits_window_idx
  on public.organization_api_rate_limits(window_started_at);
alter table public.organization_api_rate_limits enable row level security;
revoke all on public.organization_api_rate_limits from public, anon, authenticated;

create or replace function public.consume_organization_api_rate_limit(
  p_secret_hash text,
  p_limit integer default 120,
  p_window_seconds integer default 60
) returns table(allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_key_id uuid;
  v_window timestamptz;
  v_count integer;
  v_retry integer;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_limit < 1 or p_limit > 600
    or p_window_seconds < 10 or p_window_seconds > 3600 then
    raise exception 'Invalid rate limit parameters' using errcode = '22023';
  end if;

  update public.organization_api_keys k set last_used_at = pg_catalog.now()
  where k.secret_hash = p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > pg_catalog.now())
  returning k.id into v_key_id;
  if not found then raise exception 'Invalid API key' using errcode = '42501'; end if;

  v_window := pg_catalog.to_timestamp(
    pg_catalog.floor(pg_catalog.extract(epoch from pg_catalog.clock_timestamp()) / p_window_seconds) * p_window_seconds
  );

  insert into public.organization_api_rate_limits(api_key_id, window_started_at, request_count)
  values(v_key_id, v_window, 1)
  on conflict (api_key_id, window_started_at)
  do update set request_count = public.organization_api_rate_limits.request_count + 1
  returning request_count into v_count;

  v_retry := greatest(1, ceil(p_window_seconds - pg_catalog.extract(epoch from (pg_catalog.clock_timestamp() - v_window)))::integer);

  delete from public.organization_api_rate_limits
  where window_started_at < pg_catalog.now() - interval '2 days';

  return query select v_count <= p_limit, greatest(0, p_limit - v_count), v_retry;
end;
$function$;

revoke all on function public.consume_organization_api_rate_limit(text,integer,integer) from public;
grant execute on function public.consume_organization_api_rate_limit(text,integer,integer) to anon, authenticated;
