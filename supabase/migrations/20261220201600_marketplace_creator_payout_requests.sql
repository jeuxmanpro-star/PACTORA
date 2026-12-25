create table public.marketplace_creator_payout_requests (
 id uuid primary key default gen_random_uuid(),
 creator_user_id uuid not null references auth.users(id) on delete restrict,
 currency varchar(3) not null check(currency in ('XOF','XAF','EUR','USD')),
 amount_minor bigint not null check(amount_minor between 1 and 9007199254740991),
 status text not null default 'requested' check(status in ('requested','approved','processing','paid','rejected','canceled')),
 provider_code text check(provider_code is null or provider_code in ('cinetpay','paydunya','manual')),
 provider_transfer_ref text,
 admin_note text,
 requested_at timestamptz not null default now(),
 reviewed_by uuid references auth.users(id) on delete restrict,
 reviewed_at timestamptz,
 paid_at timestamptz,
 updated_at timestamptz not null default now(),
 check((status='paid' and paid_at is not null and provider_transfer_ref is not null) or (status<>'paid' and paid_at is null))
);
create unique index marketplace_creator_payout_provider_ref_unique on public.marketplace_creator_payout_requests(provider_code,provider_transfer_ref) where provider_transfer_ref is not null;
create index marketplace_creator_payout_user_history_idx on public.marketplace_creator_payout_requests(creator_user_id,requested_at desc);
create index marketplace_creator_payout_queue_idx on public.marketplace_creator_payout_requests(requested_at asc) where status in ('requested','approved','processing');
alter table public.marketplace_creator_payout_requests enable row level security;
revoke all on public.marketplace_creator_payout_requests from anon,authenticated;
grant select on public.marketplace_creator_payout_requests to authenticated;
create policy marketplace_creator_payout_owner_read on public.marketplace_creator_payout_requests for select to authenticated using(creator_user_id=auth.uid());
alter table public.marketplace_creator_ledger_entries add column payout_request_id uuid references public.marketplace_creator_payout_requests(id) on delete restrict;
create unique index marketplace_creator_ledger_payout_entry_unique on public.marketplace_creator_ledger_entries(payout_request_id,entry_type) where payout_request_id is not null;

create or replace function public.create_marketplace_creator_payout_request(p_amount_minor bigint,p_currency text default 'XOF')
returns public.marketplace_creator_payout_requests language plpgsql security definer set search_path=public as $$
declare v_profile public.marketplace_creator_profiles; v_balance bigint; v_reserved bigint; v_request public.marketplace_creator_payout_requests;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_currency not in ('XOF','XAF','EUR','USD') or p_amount_minor is null or p_amount_minor not between 1 and 9007199254740991 then raise exception 'Invalid payout amount or currency'; end if;
 select * into v_profile from public.marketplace_creator_profiles where user_id=auth.uid() for update;
 if not found then raise exception 'A public creator profile is required before requesting a payout'; end if;
 select coalesce(sum(amount_minor),0)::bigint into v_balance from public.marketplace_creator_ledger_entries where creator_user_id=auth.uid() and currency=p_currency;
 select coalesce(sum(amount_minor),0)::bigint into v_reserved from public.marketplace_creator_payout_requests
  where creator_user_id=auth.uid() and currency=p_currency and status in ('requested','approved','processing');
 if p_amount_minor>greatest(v_balance-v_reserved,0) then raise exception 'Insufficient available creator balance'; end if;
 insert into public.marketplace_creator_payout_requests(creator_user_id,currency,amount_minor)
 values(auth.uid(),p_currency,p_amount_minor) returning * into v_request;
 return v_request;
end; $$;
revoke all on function public.create_marketplace_creator_payout_request(bigint,text) from public,anon;
grant execute on function public.create_marketplace_creator_payout_request(bigint,text) to authenticated;

create or replace function public.list_marketplace_creator_payout_requests(p_limit integer default 100)
returns table(request_id uuid,creator_user_id uuid,creator_name text,currency text,amount_minor bigint,status text,provider_code text,provider_transfer_ref text,admin_note text,requested_at timestamptz)
language plpgsql stable security definer set search_path=public as $$
begin
 if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role','')<>'platform_admin' then raise exception 'Platform administrator permission required' using errcode='42501'; end if;
 return query select r.id,r.creator_user_id,p.display_name,r.currency,r.amount_minor,r.status,r.provider_code,r.provider_transfer_ref,r.admin_note,r.requested_at
 from public.marketplace_creator_payout_requests r left join public.marketplace_creator_profiles p on p.user_id=r.creator_user_id
 where r.status in ('requested','approved','processing') order by r.requested_at asc limit greatest(1,least(coalesce(p_limit,100),200));
end; $$;
revoke all on function public.list_marketplace_creator_payout_requests(integer) from public,anon;
grant execute on function public.list_marketplace_creator_payout_requests(integer) to authenticated;

create or replace function public.review_marketplace_creator_payout_request(p_request_id uuid,p_action text,p_note text default null,p_provider_code text default null,p_provider_transfer_ref text default null)
returns void language plpgsql security definer set search_path=public as $$
declare r public.marketplace_creator_payout_requests;
begin
 if auth.uid() is null or coalesce(auth.jwt()->'app_metadata'->>'role','')<>'platform_admin' then raise exception 'Platform administrator permission required' using errcode='42501'; end if;
 select * into r from public.marketplace_creator_payout_requests where id=p_request_id for update;
 if not found then raise exception 'Payout request not found'; end if;
 if p_action='approve' and r.status='requested' then
  update public.marketplace_creator_payout_requests set status='approved',reviewed_by=auth.uid(),reviewed_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
 elsif p_action='processing' and r.status='approved' then
  update public.marketplace_creator_payout_requests set status='processing',provider_code=coalesce(p_provider_code,provider_code),reviewed_by=auth.uid(),reviewed_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
 elsif p_action='reject' and r.status in ('requested','approved','processing') then
  update public.marketplace_creator_payout_requests set status='rejected',reviewed_by=auth.uid(),reviewed_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
 elsif p_action='paid' and r.status in ('approved','processing') then
  if p_provider_code not in ('cinetpay','paydunya','manual') or char_length(coalesce(p_provider_transfer_ref,'')) not between 1 and 255 then raise exception 'Confirmed transfer reference is required'; end if;
  update public.marketplace_creator_payout_requests set status='paid',provider_code=p_provider_code,provider_transfer_ref=p_provider_transfer_ref,reviewed_by=auth.uid(),reviewed_at=now(),paid_at=now(),admin_note=nullif(left(btrim(coalesce(p_note,'')),1000),'') where id=r.id;
  insert into public.marketplace_creator_ledger_entries(creator_user_id,creator_organization_id,payout_request_id,entry_type,amount_minor,currency,description)
  select r.creator_user_id,cp.publisher_organization_id,r.id,'payout_debit',-r.amount_minor,r.currency,'Reversement créateur confirmé'
  from public.marketplace_pact_packages cp where cp.publisher_user_id=r.creator_user_id
  order by cp.created_at asc limit 1
  on conflict(payout_request_id,entry_type) where payout_request_id is not null do nothing;
 else
  raise exception 'Invalid payout state transition';
 end if;
end; $$;
revoke all on function public.review_marketplace_creator_payout_request(uuid,text,text,text,text) from public,anon;
grant execute on function public.review_marketplace_creator_payout_request(uuid,text,text,text,text) to authenticated;

create or replace function public.get_marketplace_creator_balance(p_currency text default 'XOF')
returns table(currency text,available_minor bigint,ledger_entries bigint)
language plpgsql stable security definer set search_path=public as $$
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if upper(p_currency) not in ('XOF','XAF','EUR','USD') then raise exception 'Unsupported currency'; end if;
 return query
 select upper(p_currency),
  greatest(coalesce((select sum(e.amount_minor) from public.marketplace_creator_ledger_entries e where e.creator_user_id=auth.uid() and e.currency=upper(p_currency)),0)
   -coalesce((select sum(r.amount_minor) from public.marketplace_creator_payout_requests r where r.creator_user_id=auth.uid() and r.currency=upper(p_currency) and r.status in ('requested','approved','processing')),0),0)::bigint,
  (select count(*) from public.marketplace_creator_ledger_entries e where e.creator_user_id=auth.uid() and e.currency=upper(p_currency))::bigint;
end; $$;
revoke all on function public.get_marketplace_creator_balance(text) from public,anon;
grant execute on function public.get_marketplace_creator_balance(text) to authenticated;
