-- Keep the immutable offer history and the package access policy in sync.
create or replace function public.set_marketplace_pact_offer(p_package_id uuid,p_sale_mode text,p_currency text,p_amount_minor bigint)
returns public.marketplace_pact_offers language plpgsql security definer set search_path=public as $$
declare v_package public.marketplace_pact_packages; v_version integer; v_offer public.marketplace_pact_offers;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into v_package from public.marketplace_pact_packages where id=p_package_id for update;
 if not found or not public.can_manage_org(v_package.publisher_organization_id) then raise exception 'Not authorized to change this offer' using errcode='42501'; end if;
 if v_package.status<>'published' then raise exception 'Only published packages can be repriced'; end if;
 if p_sale_mode not in ('free','paid') or p_currency not in ('XOF','XAF','EUR','USD')
  or p_amount_minor is null or p_amount_minor<0 or p_amount_minor>9007199254740991
  or (p_sale_mode='free' and p_amount_minor<>0) or (p_sale_mode='paid' and p_amount_minor=0) then
  raise exception 'Invalid offer amount or currency';
 end if;
 select coalesce(max(version),0)+1 into v_version from public.marketplace_pact_offers where package_id=p_package_id;
 update public.marketplace_pact_offers set status='retired' where package_id=p_package_id and status='active';
 insert into public.marketplace_pact_offers(package_id,version,sale_mode,currency,amount_minor,status,published_by)
 values(p_package_id,v_version,p_sale_mode,p_currency,p_amount_minor,'active',auth.uid()) returning * into v_offer;
 update public.marketplace_pact_packages set
  pricing_model=p_sale_mode,
  price_amount_minor=case when p_sale_mode='paid' then p_amount_minor else null end,
  price_currency=case when p_sale_mode='paid' then p_currency else null end,
  updated_at=now()
 where id=p_package_id;
 return v_offer;
end; $$;
revoke all on function public.set_marketplace_pact_offer(uuid,text,text,bigint) from public,anon;
grant execute on function public.set_marketplace_pact_offer(uuid,text,text,bigint) to authenticated;

create or replace function public.publish_marketplace_pact_package_with_offer(
 p_package_id uuid,p_organization_id uuid,p_publisher_user_id uuid,p_creator_name text,p_title text,p_description text,
 p_category text,p_version text,p_license text,p_storage_path text,p_checksum_sha256 text,p_byte_size bigint,
 p_sale_mode text,p_currency text,p_amount_minor bigint
) returns public.marketplace_pact_packages language plpgsql security definer set search_path=public as $$
declare v_package public.marketplace_pact_packages;
begin
 if p_sale_mode not in ('free','paid') or p_currency not in ('XOF','XAF','EUR','USD')
  or p_amount_minor is null or p_amount_minor<0
  or (p_sale_mode='free' and p_amount_minor<>0) or (p_sale_mode='paid' and p_amount_minor=0) then
  raise exception 'Invalid initial marketplace offer';
 end if;
 v_package:=public.publish_marketplace_pact_package(p_package_id,p_organization_id,p_publisher_user_id,p_creator_name,p_title,p_description,p_category,p_version,p_license,p_storage_path,p_checksum_sha256,p_byte_size);
 perform public.set_marketplace_pact_offer(p_package_id,p_sale_mode,p_currency,p_amount_minor);
 select * into v_package from public.marketplace_pact_packages where id=p_package_id;
 return v_package;
end; $$;
revoke all on function public.publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint) from public,anon;
grant execute on function public.publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint) to authenticated;

drop policy if exists marketplace_pact_package_read_published on storage.objects;
create policy marketplace_pact_package_read_published on storage.objects for select to authenticated
using (
 bucket_id='pactora-marketplace-pacts' and (
  exists(select 1 from public.marketplace_pact_packages p where p.storage_path=storage.objects.name and p.status='published'
   and (p.pricing_model='free' or exists(select 1 from public.marketplace_pact_entitlements e where e.package_id=p.id and e.status='active' and e.revoked_at is null and public.is_org_member(e.buyer_organization_id))))
  or exists(select 1 from public.marketplace_pact_package_versions v join public.marketplace_pact_packages p on p.id=v.package_id
   where v.storage_path=storage.objects.name and p.status='published'
   and (p.pricing_model='free' or exists(select 1 from public.marketplace_pact_entitlements e where e.package_id=p.id and e.status='active' and e.revoked_at is null and public.is_org_member(e.buyer_organization_id))))
  or exists(select 1 from public.marketplace_pact_packages p where p.publisher_organization_id::text=(storage.foldername(storage.objects.name))[1]
   and p.status in ('published','unlisted','archived') and public.is_org_member(p.publisher_organization_id))
 )
);
