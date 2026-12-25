create or replace function public.set_marketplace_commerce_policy(p_platform_fee_bps integer)
returns void language plpgsql security definer set search_path=public as $$
begin
 if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role','')<>'platform_admin' then
  raise exception 'Platform administrator permission required' using errcode='42501';
 end if;
 if p_platform_fee_bps is null or p_platform_fee_bps not between 0 and 10000 then
  raise exception 'Commission must be between 0 and 10000 basis points';
 end if;
 insert into public.marketplace_commerce_policy(singleton,platform_fee_bps,updated_by,updated_at)
 values(true,p_platform_fee_bps,auth.uid(),now())
 on conflict(singleton) do update set platform_fee_bps=excluded.platform_fee_bps,
  updated_by=excluded.updated_by,updated_at=now();
end; $$;
revoke all on function public.set_marketplace_commerce_policy(integer) from public,anon;
grant execute on function public.set_marketplace_commerce_policy(integer) to authenticated;
comment on function public.set_marketplace_commerce_policy(integer) is 'Platform-admin-only configuration. No default commission is seeded; commerce stays disabled until a policy is approved.';
