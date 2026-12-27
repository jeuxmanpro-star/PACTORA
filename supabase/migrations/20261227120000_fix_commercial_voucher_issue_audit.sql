-- Repair the voucher issuer audit payload without rewriting the original migration.
create or replace function public.create_commercial_voucher(
  target_organization_id uuid,target_kind text,target_code text,target_currency varchar,
  target_value_mode text,target_value_minor bigint,target_percent_basis_points integer,
  target_minimum_purchase_minor bigint,target_valid_from date,target_valid_until date,
  target_max_redemptions integer,target_recipient_name text,target_recipient_email text,target_terms text
) returns uuid
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  actor_id uuid := auth.uid();
  voucher_issue_year integer;
  next_sequence bigint;
  voucher_id uuid;
  normalized_code text := upper(trim(coalesce(target_code,'')));
  voucher_prefix text;
  voucher_number_value text;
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
    or coalesce(target_minimum_purchase_minor,0) < 0 or target_valid_from is null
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
  voucher_prefix := case target_kind when 'purchase_voucher' then 'BA'
    when 'gift_voucher' then 'BC' else 'CR' end;
  voucher_number_value := voucher_prefix||'-'||voucher_issue_year::text||'-'||lpad(next_sequence::text,5,'0');
  insert into public.commercial_vouchers(
    organization_id,voucher_number,kind,code_hash,code_hint,currency,value_mode,
    value_minor,percent_basis_points,balance_minor,minimum_purchase_minor,
    valid_from,valid_until,max_redemptions,recipient_name,recipient_email,terms,created_by
  ) values (
    target_organization_id,voucher_number_value,target_kind,
    encode(digest(normalized_code,'sha256'),'hex'),right(normalized_code,4),
    upper(target_currency),target_value_mode,target_value_minor,target_percent_basis_points,
    case when target_value_mode='stored_value' then target_value_minor else 0 end,
    coalesce(target_minimum_purchase_minor,0),target_valid_from,target_valid_until,
    target_max_redemptions,nullif(trim(target_recipient_name),''),nullif(lower(trim(target_recipient_email)),''),
    nullif(trim(target_terms),''),actor_id
  ) returning id into voucher_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,actor_id,'commercial_voucher.created','commercial_voucher',voucher_id,
    jsonb_build_object('kind',target_kind,'voucher_number',voucher_number_value,
      'code_hint',right(normalized_code,4),'currency',upper(target_currency)));
  return voucher_id;
end;
$$;
revoke all on function public.create_commercial_voucher(uuid,text,text,varchar,text,bigint,integer,bigint,date,date,integer,text,text,text) from public,anon;
grant execute on function public.create_commercial_voucher(uuid,text,text,varchar,text,bigint,integer,bigint,date,date,integer,text,text,text) to authenticated;
