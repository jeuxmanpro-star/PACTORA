-- Remove legacy caller-controlled quota overloads, including the original integer-only API.
drop function if exists public.consume_link_preview_quota(integer);
drop function if exists public.consume_link_preview_quota(integer, text);

create or replace function public.consume_link_preview_quota(
  target_action text default 'metadata'
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  allowed boolean := false;
  utc_period date := timezone('UTC', now())::date;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if target_action is null or target_action not in ('metadata', 'image') then
    raise exception 'Invalid preview quota action' using errcode = '22023';
  end if;

  insert into public.link_preview_usage as usage (user_id, period_start, action_type, request_count)
  values (actor_id, utc_period, target_action, 1)
  on conflict (user_id, period_start, action_type)
  do update set
    request_count = usage.request_count + 1,
    updated_at = now()
  where usage.request_count < case target_action when 'metadata' then 30 when 'image' then 100 end
  returning true into allowed;

  return coalesce(allowed, false);
end;
$$;

revoke all on function public.consume_link_preview_quota(text) from public, anon;
grant execute on function public.consume_link_preview_quota(text) to authenticated;
