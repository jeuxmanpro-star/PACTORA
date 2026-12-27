-- PACTORA voucher ledger: issued value vouchers and discount coupons.
-- Printable layouts remain in Slip Studio; this migration adds authoritative issuance
-- and redemption state without treating a PDF or barcode as proof of payment.

create table public.commercial_voucher_sequences (
  organization_id uuid not null references public.organizations(id) on delete restrict,
  issue_year integer not null,
  last_issued bigint not null default 0,
  primary key (organization_id, issue_year),
  constraint commercial_voucher_sequences_year check (issue_year between 1900 and 9999),
  constraint commercial_voucher_sequences_counter check (last_issued >= 0)
);
alter table public.commercial_voucher_sequences enable row level security;
revoke all on public.commercial_voucher_sequences from public, anon, authenticated;

create table public.commercial_vouchers (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  voucher_number text not null,
  kind text not null,
  code_hash text not null,
  code_hint text not null,
  currency varchar(3) not null,
  value_mode text not null,
  value_minor bigint not null default 0,
  percent_basis_points integer,
  balance_minor bigint not null default 0,
  minimum_purchase_minor bigint not null default 0,
  valid_from date not null default current_date,
  valid_until date,
  max_redemptions integer,
  redemption_count integer not null default 0,
  status text not null default 'active',
  recipient_name text,
  recipient_email text,
  terms text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  activated_at timestamptz not null default now(),
  constraint commercial_vouchers_org_id_unique unique (id, organization_id),
  constraint commercial_vouchers_number_unique unique (organization_id, voucher_number),
  constraint commercial_vouchers_code_unique unique (organization_id, code_hash),
  constraint commercial_vouchers_kind check (kind in ('purchase_voucher','gift_voucher','discount_coupon')),
  constraint commercial_vouchers_code_hash check (code_hash ~ '^[a-f0-9]{64}$'),
  constraint commercial_vouchers_code_hint check (code_hint ~ '^[A-Z0-9-]{4}$'),
  constraint commercial_vouchers_currency check (currency ~ '^[A-Z]{3}$'),
  constraint commercial_vouchers_mode check (
    (kind in ('purchase_voucher','gift_voucher') and value_mode='stored_value'
      and value_minor > 0 and percent_basis_points is null and balance_minor between 0 and value_minor)
    or
    (kind='discount_coupon' and value_mode='fixed'
      and value_minor > 0 and percent_basis_points is null and balance_minor=0)
    or
    (kind='discount_coupon' and value_mode='percent'
      and value_minor=0 and percent_basis_points between 1 and 10000 and balance_minor=0)
  ),
  constraint commercial_vouchers_minimum check (minimum_purchase_minor >= 0),
  constraint commercial_vouchers_dates check (valid_until is null or valid_until >= valid_from),
  constraint commercial_vouchers_max_uses check (max_redemptions is null or max_redemptions > 0),
  constraint commercial_vouchers_count check (redemption_count >= 0 and (max_redemptions is null or redemption_count <= max_redemptions)),
  constraint commercial_vouchers_status check (status in ('active','suspended','exhausted','expired','cancelled')),
  constraint commercial_vouchers_recipient check (
    (recipient_name is null or char_length(recipient_name) <= 180)
    and (recipient_email is null or char_length(recipient_email) <= 254)
    and (terms is null or char_length(terms) <= 2000)
  )
);
create index commercial_vouchers_org_recent_idx
  on public.commercial_vouchers (organization_id, created_at desc);
create index commercial_vouchers_org_status_idx
  on public.commercial_vouchers (organization_id, status, valid_until);

create table public.commercial_voucher_redemptions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  voucher_id uuid not null,
  source_reference text not null,
  currency varchar(3) not null,
  eligible_subtotal_minor bigint not null,
  discount_minor bigint not null,
  balance_before_minor bigint not null,
  balance_after_minor bigint not null,
  redeemed_by uuid not null references auth.users(id) on delete restrict,
  redeemed_at timestamptz not null default now(),
  constraint commercial_voucher_redemptions_voucher_fk
    foreign key (voucher_id, organization_id)
    references public.commercial_vouchers(id, organization_id) on delete restrict,
  constraint commercial_voucher_redemptions_idempotency unique (voucher_id, source_reference),
  constraint commercial_voucher_redemptions_reference check (char_length(trim(source_reference)) between 3 and 160),
  constraint commercial_voucher_redemptions_currency check (currency ~ '^[A-Z]{3}$'),
  constraint commercial_voucher_redemptions_amounts check (
    eligible_subtotal_minor > 0 and discount_minor > 0 and discount_minor <= eligible_subtotal_minor
    and balance_before_minor >= 0 and balance_after_minor >= 0
  )
);
create index commercial_voucher_redemptions_org_recent_idx
  on public.commercial_voucher_redemptions (organization_id, redeemed_at desc);
create index commercial_voucher_redemptions_voucher_idx
  on public.commercial_voucher_redemptions (voucher_id, redeemed_at desc);

alter table public.commercial_vouchers enable row level security;
alter table public.commercial_voucher_redemptions enable row level security;
revoke all on public.commercial_vouchers, public.commercial_voucher_redemptions from public, anon, authenticated;
-- Do not grant the base voucher table: it contains the one-way code digest.
grant select on public.commercial_voucher_redemptions to authenticated;
create policy commercial_vouchers_select_members on public.commercial_vouchers
  for select to authenticated using (public.is_org_member(organization_id));
create policy commercial_voucher_redemptions_select_members on public.commercial_voucher_redemptions
  for select to authenticated using (public.is_org_member(organization_id));

-- The read view intentionally omits the one-way code digest.
create view public.commercial_vouchers_safe
with (security_barrier = true)
as
select id, organization_id, voucher_number, kind, code_hint, currency, value_mode,
       value_minor, percent_basis_points, balance_minor, minimum_purchase_minor,
       valid_from, valid_until, max_redemptions, redemption_count, status,
       recipient_name, recipient_email, terms, created_by, created_at, updated_at, activated_at
from public.commercial_vouchers
where public.is_org_member(organization_id);
revoke all on public.commercial_vouchers_safe from public, anon;
grant select on public.commercial_vouchers_safe to authenticated;

create or replace function public.create_commercial_voucher(
  target_organization_id uuid,
  target_kind text,
  target_code text,
  target_currency varchar,
  target_value_mode text,
  target_value_minor bigint,
  target_percent_basis_points integer,
  target_minimum_purchase_minor bigint,
  target_valid_from date,
  target_valid_until date,
  target_max_redemptions integer,
  target_recipient_name text,
  target_recipient_email text,
  target_terms text
) returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  voucher_issue_year integer;
  next_sequence bigint;
  voucher_id uuid;
  normalized_code text := upper(trim(coalesce(target_code, '')));
begin
  if actor_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_kind not in ('purchase_voucher','gift_voucher','discount_coupon')
    or target_currency !~ '^[A-Z]{3}$'
    or normalized_code !~ '^[A-Z0-9][A-Z0-9-]{7,63}$'
    or target_value_mode not in ('stored_value','fixed','percent')
    or target_value_minor is null or target_value_minor < 0
    or coalesce(target_minimum_purchase_minor,0) < 0
    or target_valid_from is null
    or (target_valid_until is not null and target_valid_until < target_valid_from)
    or (target_max_redemptions is not null and target_max_redemptions < 1)
    or (target_recipient_name is not null and char_length(target_recipient_name)>180)
    or (target_recipient_email is not null and char_length(target_recipient_email)>254)
    or (target_terms is not null and char_length(target_terms)>2000) then
    raise exception 'Invalid voucher details' using errcode='22023';
  end if;
  if target_kind in ('purchase_voucher','gift_voucher') and
    (target_value_mode <> 'stored_value' or target_value_minor <= 0 or target_percent_basis_points is not null) then
    raise exception 'Stored-value vouchers require a positive amount' using errcode='22023';
  end if;
  if target_kind='discount_coupon' and (
    (target_value_mode='fixed' and (target_value_minor <= 0 or target_percent_basis_points is not null))
    or (target_value_mode='percent' and (target_value_minor <> 0 or target_percent_basis_points not between 1 and 10000))
    or target_value_mode not in ('fixed','percent')
  ) then
    raise exception 'Invalid coupon discount' using errcode='22023';
  end if;

  voucher_issue_year := extract(year from target_valid_from)::integer;
  insert into public.commercial_voucher_sequences(organization_id,issue_year,last_issued)
  values(target_organization_id,voucher_issue_year,1)
  on conflict(organization_id,issue_year) do update
    set last_issued=public.commercial_voucher_sequences.last_issued+1
  returning last_issued into next_sequence;

  insert into public.commercial_vouchers(
    organization_id,voucher_number,kind,code_hash,code_hint,currency,value_mode,
    value_minor,percent_basis_points,balance_minor,minimum_purchase_minor,
    valid_from,valid_until,max_redemptions,recipient_name,recipient_email,terms,created_by
  ) values (
    target_organization_id,
    case target_kind when 'purchase_voucher' then 'BA' when 'gift_voucher' then 'BC' else 'CR' end
      || '-' || voucher_issue_year::text || '-' || lpad(next_sequence::text,5,'0'),
    target_kind, encode(digest(normalized_code,'sha256'),'hex'), right(normalized_code,4),
    upper(target_currency),target_value_mode,target_value_minor,target_percent_basis_points,
    case when target_value_mode='stored_value' then target_value_minor else 0 end,
    coalesce(target_minimum_purchase_minor,0),target_valid_from,target_valid_until,
    target_max_redemptions,nullif(trim(target_recipient_name),''),nullif(lower(trim(target_recipient_email)),''),
    nullif(trim(target_terms),''),actor_id
  ) returning id into voucher_id;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor_id,'commercial_voucher.created','commercial_voucher',voucher_id,
    jsonb_build_object('kind',target_kind,'voucher_number',
      case target_kind when 'purchase_voucher' then 'BA' when 'gift_voucher' then 'BC' else 'CR' end
        || '-' || issue_year::text || '-' || lpad(next_sequence::text,5,'0'),
      'code_hint',right(normalized_code,4),'currency',upper(target_currency)));
  return voucher_id;
end;
$$;

create or replace function public.quote_commercial_voucher(
  target_organization_id uuid,
  target_code text,
  target_currency varchar,
  target_eligible_subtotal_minor bigint
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  voucher public.commercial_vouchers%rowtype;
  normalized_code text := upper(trim(coalesce(target_code,'')));
  applied_minor bigint;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_edit_org(target_organization_id) then
    raise exception 'Organization access required' using errcode='42501';
  end if;
  if normalized_code !~ '^[A-Z0-9][A-Z0-9-]{7,63}$'
    or target_currency !~ '^[A-Z]{3}$'
    or target_eligible_subtotal_minor is null or target_eligible_subtotal_minor <= 0 then
    raise exception 'Voucher is not valid' using errcode='P0002';
  end if;
  select * into voucher from public.commercial_vouchers v
  where v.organization_id=target_organization_id
    and v.code_hash=encode(digest(normalized_code,'sha256'),'hex');
  if not found or voucher.status <> 'active' or voucher.currency <> upper(target_currency)
    or voucher.valid_from > current_date
    or (voucher.valid_until is not null and voucher.valid_until < current_date)
    or target_eligible_subtotal_minor < voucher.minimum_purchase_minor
    or (voucher.max_redemptions is not null and voucher.redemption_count >= voucher.max_redemptions)
    or (voucher.value_mode='stored_value' and voucher.balance_minor <= 0) then
    raise exception 'Voucher is not valid' using errcode='P0002';
  end if;
  if voucher.value_mode='stored_value' then
    applied_minor := least(voucher.balance_minor,target_eligible_subtotal_minor);
  elsif voucher.value_mode='fixed' then
    applied_minor := least(voucher.value_minor,target_eligible_subtotal_minor);
  else
    applied_minor := floor(target_eligible_subtotal_minor::numeric * voucher.percent_basis_points / 10000)::bigint;
  end if;
  if applied_minor <= 0 then raise exception 'Voucher is not valid' using errcode='P0002'; end if;
  return jsonb_build_object(
    'voucher_id',voucher.id,'voucher_number',voucher.voucher_number,'kind',voucher.kind,
    'currency',voucher.currency,'discount_minor',applied_minor,
    'remaining_balance_minor',case when voucher.value_mode='stored_value' then voucher.balance_minor-applied_minor else null end
  );
end;
$$;

create or replace function public.redeem_commercial_voucher(
  target_organization_id uuid,
  target_code text,
  target_currency varchar,
  target_eligible_subtotal_minor bigint,
  target_source_reference text
) returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  voucher public.commercial_vouchers%rowtype;
  existing public.commercial_voucher_redemptions%rowtype;
  normalized_code text := upper(trim(coalesce(target_code,'')));
  applied_minor bigint;
  remaining_minor bigint;
  redemption_id uuid;
begin
  if actor_id is null then raise exception 'Authentication required' using errcode='28000'; end if;
  if not public.can_edit_org(target_organization_id) then
    raise exception 'Organization access required' using errcode='42501';
  end if;
  if normalized_code !~ '^[A-Z0-9][A-Z0-9-]{7,63}$'
    or target_currency !~ '^[A-Z]{3}$'
    or target_eligible_subtotal_minor is null or target_eligible_subtotal_minor <= 0
    or target_source_reference is null
    or char_length(trim(target_source_reference)) not between 3 and 160 then
    raise exception 'Voucher is not valid' using errcode='P0002';
  end if;
  select * into voucher from public.commercial_vouchers v
  where v.organization_id=target_organization_id
    and v.code_hash=encode(digest(normalized_code,'sha256'),'hex')
  for update;
  if not found then raise exception 'Voucher is not valid' using errcode='P0002'; end if;

  select * into existing from public.commercial_voucher_redemptions r
  where r.voucher_id=voucher.id and r.source_reference=trim(target_source_reference);
  if found then
    if existing.currency <> upper(target_currency)
      or existing.eligible_subtotal_minor <> target_eligible_subtotal_minor then
      raise exception 'Redemption reference already used with different values' using errcode='23505';
    end if;
    return jsonb_build_object('redemption_id',existing.id,'voucher_id',voucher.id,
      'discount_minor',existing.discount_minor,'remaining_balance_minor',existing.balance_after_minor,
      'idempotent',true);
  end if;

  if voucher.status <> 'active' or voucher.currency <> upper(target_currency)
    or voucher.valid_from > current_date
    or (voucher.valid_until is not null and voucher.valid_until < current_date)
    or target_eligible_subtotal_minor < voucher.minimum_purchase_minor
    or (voucher.max_redemptions is not null and voucher.redemption_count >= voucher.max_redemptions)
    or (voucher.value_mode='stored_value' and voucher.balance_minor <= 0) then
    raise exception 'Voucher is not valid' using errcode='P0002';
  end if;
  if voucher.value_mode='stored_value' then
    applied_minor := least(voucher.balance_minor,target_eligible_subtotal_minor);
    remaining_minor := voucher.balance_minor-applied_minor;
  elsif voucher.value_mode='fixed' then
    applied_minor := least(voucher.value_minor,target_eligible_subtotal_minor);
    remaining_minor := 0;
  else
    applied_minor := floor(target_eligible_subtotal_minor::numeric * voucher.percent_basis_points / 10000)::bigint;
    remaining_minor := 0;
  end if;
  if applied_minor <= 0 then raise exception 'Voucher is not valid' using errcode='P0002'; end if;

  insert into public.commercial_voucher_redemptions(
    organization_id,voucher_id,source_reference,currency,eligible_subtotal_minor,
    discount_minor,balance_before_minor,balance_after_minor,redeemed_by
  ) values (
    target_organization_id,voucher.id,trim(target_source_reference),upper(target_currency),
    target_eligible_subtotal_minor,applied_minor,voucher.balance_minor,remaining_minor,actor_id
  ) returning id into redemption_id;

  update public.commercial_vouchers
  set balance_minor=remaining_minor,
      redemption_count=redemption_count+1,
      status=case
        when (value_mode='stored_value' and remaining_minor=0)
          or (max_redemptions is not null and redemption_count+1>=max_redemptions)
        then 'exhausted' else status end,
      updated_at=now()
  where id=voucher.id;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor_id,'commercial_voucher.redeemed',
    'commercial_voucher_redemption',redemption_id,
    jsonb_build_object('voucher_id',voucher.id,'voucher_number',voucher.voucher_number,
      'source_reference',trim(target_source_reference),'discount_minor',applied_minor,
      'currency',upper(target_currency),'remaining_balance_minor',remaining_minor));

  return jsonb_build_object('redemption_id',redemption_id,'voucher_id',voucher.id,
    'discount_minor',applied_minor,'remaining_balance_minor',
    case when voucher.value_mode='stored_value' then remaining_minor else null end,
    'idempotent',false);
end;
$$;

revoke all on function public.create_commercial_voucher(uuid,text,text,varchar,text,bigint,integer,bigint,date,date,integer,text,text,text) from public, anon;
revoke all on function public.quote_commercial_voucher(uuid,text,varchar,bigint) from public, anon;
revoke all on function public.redeem_commercial_voucher(uuid,text,varchar,bigint,text) from public, anon;
grant execute on function public.create_commercial_voucher(uuid,text,text,varchar,text,bigint,integer,bigint,date,date,integer,text,text,text) to authenticated;
grant execute on function public.quote_commercial_voucher(uuid,text,varchar,bigint) to authenticated;
grant execute on function public.redeem_commercial_voucher(uuid,text,varchar,bigint,text) to authenticated;

-- Redemptions are immutable evidence; corrections use a compensating workflow later.
create or replace function public.guard_commercial_voucher_redemption_immutable()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin
  raise exception 'Voucher redemption records are immutable' using errcode='23514';
end;
$$;
revoke all on function public.guard_commercial_voucher_redemption_immutable() from public,anon,authenticated;
create trigger commercial_voucher_redemptions_immutable
before update or delete on public.commercial_voucher_redemptions
for each row execute function public.guard_commercial_voucher_redemption_immutable();

-- A voucher is never physically deleted. Administrative cancellation/suspension
-- can be added through separately audited manager RPCs without rewriting redemption history.
