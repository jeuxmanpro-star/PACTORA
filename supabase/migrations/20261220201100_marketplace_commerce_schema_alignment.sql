-- Align marketplace storage and package publication with the canonical commerce ledger.
drop function if exists public.publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint);
drop function if exists public.set_marketplace_pact_offer(uuid,text,text,bigint);
drop table if exists public.marketplace_pact_offers cascade;

create or replace function public.publish_marketplace_pact_package_with_pricing(
 p_package_id uuid,p_organization_id uuid,p_publisher_user_id uuid,p_creator_name text,
 p_title text,p_description text,p_category text,p_version text,p_license text,
 p_storage_path text,p_checksum_sha256 text,p_byte_size bigint,
 p_pricing_model text,p_price_amount_minor bigint,p_price_currency text
) returns public.marketplace_pact_packages
language plpgsql security definer set search_path=public as $$
declare v_package public.marketplace_pact_packages;
begin
 if p_pricing_model not in ('free','paid') then raise exception 'Invalid marketplace pricing model'; end if;
 if p_pricing_model='free' and (p_price_amount_minor is not null or p_price_currency is not null) then raise exception 'Free packages cannot carry a price'; end if;
 if p_pricing_model='paid' and (p_price_amount_minor is null or p_price_amount_minor<1 or p_price_amount_minor>9007199254740991 or upper(p_price_currency) not in ('XOF','XAF','EUR','USD')) then raise exception 'Invalid paid package price'; end if;
 v_package:=public.publish_marketplace_pact_package(p_package_id,p_organization_id,p_publisher_user_id,p_creator_name,p_title,p_description,p_category,p_version,p_license,p_storage_path,p_checksum_sha256,p_byte_size);
 v_package:=public.set_marketplace_pact_pricing(p_package_id,p_pricing_model,p_price_amount_minor,p_price_currency);
 return v_package;
end; $$;
revoke all on function public.publish_marketplace_pact_package_with_pricing(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,bigint,text) from public,anon;
grant execute on function public.publish_marketplace_pact_package_with_pricing(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,bigint,text) to authenticated;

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