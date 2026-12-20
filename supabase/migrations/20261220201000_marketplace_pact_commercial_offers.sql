create table if not exists public.marketplace_pact_offers (
 id uuid primary key default gen_random_uuid(), package_id uuid not null references public.marketplace_pact_packages(id) on delete cascade,
 version integer not null check(version>0), sale_mode text not null check(sale_mode in ('free','paid')),
 currency varchar(3) not null check(currency in ('XOF','XAF','EUR','USD')),
 amount_minor bigint not null check(amount_minor between 0 and 9007199254740991),
 status text not null default 'active' check(status in ('active','retired')),
 published_by uuid not null references auth.users(id) on delete restrict, created_at timestamptz not null default now(),
 constraint marketplace_pact_offers_amount_mode check((sale_mode='free' and amount_minor=0) or (sale_mode='paid' and amount_minor>0)),
 unique(package_id,version)
);
create unique index if not exists marketplace_pact_offers_one_active_idx on public.marketplace_pact_offers(package_id) where status='active';
create index if not exists marketplace_pact_offers_catalog_idx on public.marketplace_pact_offers(currency,sale_mode,amount_minor) where status='active';
alter table public.marketplace_pact_offers enable row level security;
revoke all on public.marketplace_pact_offers from anon,authenticated;
grant select on public.marketplace_pact_offers to authenticated;
drop policy if exists marketplace_pact_offers_read on public.marketplace_pact_offers;
create policy marketplace_pact_offers_read on public.marketplace_pact_offers for select to authenticated
using ((status='active' and exists(select 1 from public.marketplace_pact_packages p where p.id=package_id and p.status='published'))
 or exists(select 1 from public.marketplace_pact_packages p where p.id=package_id and public.is_org_member(p.publisher_organization_id)));

create or replace function public.set_marketplace_pact_offer(p_package_id uuid,p_sale_mode text,p_currency text,p_amount_minor bigint)
returns public.marketplace_pact_offers language plpgsql security definer set search_path=public as $$
declare v_package public.marketplace_pact_packages; v_version integer; v_offer public.marketplace_pact_offers;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select * into v_package from public.marketplace_pact_packages where id=p_package_id for update;
 if not found or not public.can_manage_org(v_package.publisher_organization_id) then raise exception 'Not authorized to change this offer' using errcode='42501'; end if;
 if p_sale_mode not in ('free','paid') or p_currency not in ('XOF','XAF','EUR','USD') or p_amount_minor is null or p_amount_minor<0 or p_amount_minor>9007199254740991 or (p_sale_mode='free' and p_amount_minor<>0) or (p_sale_mode='paid' and p_amount_minor=0) then raise exception 'Invalid offer amount or currency'; end if;
 select coalesce(max(version),0)+1 into v_version from public.marketplace_pact_offers where package_id=p_package_id;
 update public.marketplace_pact_offers set status='retired' where package_id=p_package_id and status='active';
 insert into public.marketplace_pact_offers(package_id,version,sale_mode,currency,amount_minor,status,published_by) values(p_package_id,v_version,p_sale_mode,p_currency,p_amount_minor,'active',auth.uid()) returning * into v_offer;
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
 if p_sale_mode not in ('free','paid') or p_currency not in ('XOF','XAF','EUR','USD') or p_amount_minor is null or p_amount_minor<0 or (p_sale_mode='free' and p_amount_minor<>0) or (p_sale_mode='paid' and p_amount_minor=0) then raise exception 'Invalid initial marketplace offer'; end if;
 v_package:=public.publish_marketplace_pact_package(p_package_id,p_organization_id,p_publisher_user_id,p_creator_name,p_title,p_description,p_category,p_version,p_license,p_storage_path,p_checksum_sha256,p_byte_size);
 perform public.set_marketplace_pact_offer(p_package_id,p_sale_mode,p_currency,p_amount_minor);
 return v_package;
end; $$;
revoke all on function public.publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint) from public,anon;
grant execute on function public.publish_marketplace_pact_package_with_offer(uuid,uuid,uuid,text,text,text,text,text,text,text,text,bigint,text,text,bigint) to authenticated;
insert into public.marketplace_pact_offers(package_id,version,sale_mode,currency,amount_minor,status,published_by)
select p.id,1,'free','XOF',0,'active',p.publisher_user_id from public.marketplace_pact_packages p
where not exists(select 1 from public.marketplace_pact_offers o where o.package_id=p.id) on conflict(package_id,version) do nothing;