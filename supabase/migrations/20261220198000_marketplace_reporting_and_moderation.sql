-- The development database already contains the canonical reports schema,
-- moderator registry, RLS policies and moderation decision RPC. This migration
-- adds the missing bounded queue reader without duplicating those objects.
create or replace function public.list_marketplace_pact_reports(p_limit integer default 100)
returns table (
  report_id uuid,
  package_id uuid,
  review_id uuid,
  package_title text,
  creator_name text,
  reason text,
  details text,
  status text,
  created_at timestamptz,
  reporter_user_id uuid
)
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or not public.is_marketplace_moderator() then
    raise exception 'Marketplace moderator permission required' using errcode='42501';
  end if;
  return query
    select r.id, r.package_id, r.review_id, p.title, p.creator_name,
           r.reason, r.details, r.status, r.created_at, r.reporter_user_id
    from public.marketplace_pact_reports r
    left join public.marketplace_pact_packages p on p.id = r.package_id
    where r.status in ('open','in_review')
    order by r.created_at asc
    limit greatest(1, least(coalesce(p_limit, 100), 200));
end;
$$;
revoke all on function public.list_marketplace_pact_reports(integer) from public, anon;
grant execute on function public.list_marketplace_pact_reports(integer) to authenticated;
