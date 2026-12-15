\set ON_ERROR_STOP on

-- Dedicated identities keep link-preview quota fixtures isolated from other suites.
reset role;
select set_config(
  'pactora.link_preview.organization',
  (select id::text from public.organizations where slug = 'pactora-test-org'),
  false
);
insert into auth.users (id, email, raw_user_meta_data)
values
  ('60000000-0000-4000-8000-000000000006', 'preview-owner@example.test', '{"full_name":"Preview Owner"}'),
  ('70000000-0000-4000-8000-000000000007', 'preview-other@example.test', '{"full_name":"Preview Other"}'),
  ('80000000-0000-4000-8000-000000000008', 'preview-race@example.test', '{"full_name":"Preview Race"}');

-- Authenticated users can atomically consume their own metadata quota.
set role authenticated;
select set_config('request.jwt.claim.sub', '60000000-0000-4000-8000-000000000006', false);
select set_config('request.jwt.claims', '{"sub":"60000000-0000-4000-8000-000000000006","email":"preview-owner@example.test"}', false);

do $test$
declare
  attempt integer;
  allowed boolean;
begin
  for attempt in 1..30 loop
    allowed := public.consume_link_preview_quota('metadata');
    if not allowed then
      raise exception 'Metadata quota blocked before the configured limit';
    end if;
  end loop;

  if public.consume_link_preview_quota('metadata') then
    raise exception 'Metadata quota allowed a request beyond its configured limit';
  end if;

  -- Image requests have an independent budget and cannot consume metadata allowance.
  for attempt in 1..100 loop
    allowed := public.consume_link_preview_quota('image');
    if not allowed then
      raise exception 'Image quota blocked before the configured limit';
    end if;
  end loop;

  if public.consume_link_preview_quota('image') then
    raise exception 'Image quota allowed a request beyond its configured limit';
  end if;
end;
$test$;

-- A different authenticated identity receives a separate counter for the same UTC day.
reset role;
set role authenticated;
select set_config('request.jwt.claim.sub', '70000000-0000-4000-8000-000000000007', false);
select set_config('request.jwt.claims', '{"sub":"70000000-0000-4000-8000-000000000007","email":"preview-other@example.test"}', false);
select 1 / case when public.consume_link_preview_quota('metadata') then 1 else 0 end;

-- Invalid action names and limits are rejected by the database function.
do $test$
begin
  begin
    perform public.consume_link_preview_quota(30, 'arbitrary');
    raise exception 'Unknown quota action was accepted';
  exception when invalid_parameter_value then null;
  end;

  if to_regprocedure('public.consume_link_preview_quota(integer,text)') is not null
     or to_regprocedure('public.consume_link_preview_quota(integer)') is not null then
    raise exception 'Legacy caller-controlled quota signature still exists';
  end if;
end;
$test$;

-- Authenticated users cannot read or mutate the raw counters or organization cache.
do $test$
begin
  begin
    perform count(*) from public.link_preview_usage;
    raise exception 'Authenticated user unexpectedly read raw preview quota counters';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.link_preview_usage (user_id, period_start, action_type, request_count)
    values (auth.uid(), timezone('UTC', now())::date, 'metadata', 0);
    raise exception 'Authenticated user unexpectedly wrote raw preview quota counters';
  exception when insufficient_privilege then null;
  end;

  begin
    perform count(*) from public.link_preview_cache;
    raise exception 'Authenticated user unexpectedly read the private preview cache';
  exception when insufficient_privilege then null;
  end;

  begin
    insert into public.link_preview_cache (
      organization_id, url_hash, requested_url, final_url, expires_at
    ) values (
      current_setting('pactora.link_preview.organization')::uuid,
      repeat('a', 64), 'https://example.com/', 'https://example.com/', now() + interval '1 day'
    );
    raise exception 'Authenticated user unexpectedly wrote the private preview cache';
  exception when insufficient_privilege then null;
  end;
end;
$test$;

-- Only the trusted server role can maintain the organization-scoped metadata cache.
reset role;
set role service_role;
insert into public.link_preview_cache (
  organization_id, url_hash, requested_url, final_url, title, site_name, expires_at
) values (
  current_setting('pactora.link_preview.organization')::uuid,
  repeat('b', 64), 'https://example.com/article', 'https://example.com/article',
  'Preview integration test', 'Example', now() + interval '1 day'
);
select 1 / case when count(*) = 1
  and min(title) = 'Preview integration test'
  then 1 else 0 end
from public.link_preview_cache
where organization_id = current_setting('pactora.link_preview.organization')::uuid
  and url_hash = repeat('b', 64);
