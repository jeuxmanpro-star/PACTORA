-- Authenticated webhook deliveries receive an atomic per-endpoint fixed-window quota.
create table if not exists public.organization_workflow_webhook_rate_limits (
  endpoint_id uuid not null references public.organization_workflow_webhook_endpoints(id) on delete cascade,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count > 0),
  primary key (endpoint_id, window_started_at)
);
create index if not exists organization_workflow_webhook_rate_limits_window_idx
  on public.organization_workflow_webhook_rate_limits(window_started_at);
alter table public.organization_workflow_webhook_rate_limits enable row level security;
revoke all on public.organization_workflow_webhook_rate_limits from public, anon, authenticated;
grant all on public.organization_workflow_webhook_rate_limits to service_role;

create or replace function public.consume_workflow_webhook_rate_limit(
  p_endpoint_id uuid,
  p_limit integer default 120,
  p_window_seconds integer default 60
) returns table(allowed boolean, remaining integer, retry_after_seconds integer)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_window timestamptz;
  v_count integer;
  v_retry integer;
begin
  if p_endpoint_id is null or p_limit < 1 or p_limit > 600
    or p_window_seconds < 10 or p_window_seconds > 3600 then
    raise exception 'Invalid webhook rate limit parameters' using errcode = '22023';
  end if;

  perform 1 from public.organization_workflow_webhook_endpoints e
  where e.id = p_endpoint_id and e.is_enabled and e.revoked_at is null;
  if not found then raise exception 'Webhook endpoint unavailable' using errcode = 'P0002'; end if;

  v_window := pg_catalog.to_timestamp(
    pg_catalog.floor(extract(epoch from pg_catalog.clock_timestamp()) / p_window_seconds) * p_window_seconds
  );
  insert into public.organization_workflow_webhook_rate_limits(endpoint_id, window_started_at, request_count)
  values(p_endpoint_id, v_window, 1)
  on conflict (endpoint_id, window_started_at)
  do update set request_count = public.organization_workflow_webhook_rate_limits.request_count + 1
  returning request_count into v_count;

  v_retry := greatest(1, ceil(p_window_seconds - extract(epoch from (pg_catalog.clock_timestamp() - v_window)))::integer);
  delete from public.organization_workflow_webhook_rate_limits
  where window_started_at < pg_catalog.now() - interval '2 days';
  return query select v_count <= p_limit, greatest(0, p_limit - v_count), v_retry;
end;
$function$;

revoke all on function public.consume_workflow_webhook_rate_limit(uuid,integer,integer) from public, anon, authenticated;
grant execute on function public.consume_workflow_webhook_rate_limit(uuid,integer,integer) to service_role;
