-- Extend bounded retention to the independent image-proxy quota ledger.
create or replace function public.cleanup_link_preview_data(
  target_cache_batch_size integer default 500,
  target_usage_retention_days integer default 90,
  target_usage_batch_size integer default 1000
)
returns table(cache_rows_deleted integer, usage_rows_deleted integer)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  cache_deleted integer := 0;
  usage_deleted integer := 0;
  image_usage_deleted integer := 0;
  utc_today date := timezone('UTC', now())::date;
begin
  if coalesce(auth.jwt() ->> 'role', '') <> 'service_role' then
    raise exception 'Service role required for link preview retention' using errcode = '42501';
  end if;
  if target_cache_batch_size is null or target_cache_batch_size not between 1 and 1000
     or target_usage_batch_size is null or target_usage_batch_size not between 1 and 5000
     or target_usage_retention_days is null or target_usage_retention_days not between 30 and 3650 then
    raise exception 'Invalid link preview retention bounds' using errcode = '22023';
  end if;

  with stale as (
    select ctid
    from public.link_preview_cache
    where expires_at <= now()
    order by expires_at, organization_id, url_hash
    limit target_cache_batch_size
    for update skip locked
  )
  delete from public.link_preview_cache cache
  using stale
  where cache.ctid = stale.ctid;
  get diagnostics cache_deleted = row_count;

  with stale as (
    select ctid
    from public.link_preview_usage
    where period_start < utc_today - target_usage_retention_days
    order by period_start, user_id
    limit target_usage_batch_size
    for update skip locked
  )
  delete from public.link_preview_usage usage
  using stale
  where usage.ctid = stale.ctid;
  get diagnostics usage_deleted = row_count;

  with stale as (
    select ctid
    from public.link_preview_image_usage
    where period_start < utc_today - target_usage_retention_days
    order by period_start, user_id
    limit target_usage_batch_size
    for update skip locked
  )
  delete from public.link_preview_image_usage usage
  using stale
  where usage.ctid = stale.ctid;
  get diagnostics image_usage_deleted = row_count;

  return query select cache_deleted, usage_deleted + image_usage_deleted;
end;
$$;

revoke all on function public.cleanup_link_preview_data(integer, integer, integer) from public, anon, authenticated;
grant execute on function public.cleanup_link_preview_data(integer, integer, integer) to service_role;
