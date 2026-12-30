-- Organization identity and regional settings.
-- Settings are changed only through an administrator-checked RPC so each update is audited.

alter table public.organizations
  add column legal_name text,
  add column contact_email text,
  add column contact_phone text,
  add column address_line1 text,
  add column address_line2 text,
  add column city text,
  add column region text,
  add column postal_code text,
  add column country_code text not null default 'BF',
  add column currency_code text not null default 'XOF',
  add column timezone text not null default 'Africa/Ouagadougou',
  add column locale text not null default 'fr-FR';

alter table public.organizations
  add constraint organizations_legal_name_length check (legal_name is null or char_length(legal_name) <= 180),
  add constraint organizations_contact_email_format check (
    contact_email is null or (
      char_length(contact_email) <= 254
      and contact_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    )
  ),
  add constraint organizations_contact_phone_length check (contact_phone is null or char_length(contact_phone) <= 40),
  add constraint organizations_address_line1_length check (address_line1 is null or char_length(address_line1) <= 180),
  add constraint organizations_address_line2_length check (address_line2 is null or char_length(address_line2) <= 180),
  add constraint organizations_city_length check (city is null or char_length(city) <= 100),
  add constraint organizations_region_length check (region is null or char_length(region) <= 100),
  add constraint organizations_postal_code_length check (postal_code is null or char_length(postal_code) <= 24),
  add constraint organizations_country_code_format check (country_code ~ '^[A-Z]{2}$'),
  add constraint organizations_currency_code_format check (currency_code ~ '^[A-Z]{3}$'),
  add constraint organizations_timezone_length check (char_length(timezone) between 1 and 80),
  add constraint organizations_locale_format check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$');

create or replace function public.update_organization_settings(
  target_organization_id uuid,
  settings jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  changed_fields text[];
  unknown_key text;
  normalized_email text;
  next_timezone text;
  current_org public.organizations%rowtype;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_admin(target_organization_id) then
    raise exception 'Organization administrator required' using errcode = '42501';
  end if;
  if settings is null or jsonb_typeof(settings) <> 'object' then
    raise exception 'Settings must be a JSON object' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_each(settings) item
    where jsonb_typeof(item.value) <> 'string'
  ) then
    raise exception 'Every organization setting must be a string' using errcode = '22023';
  end if;

  select key into unknown_key
  from jsonb_object_keys(settings) as setting_key(key)
  where key not in (
    'name', 'legal_name', 'contact_email', 'contact_phone',
    'address_line1', 'address_line2', 'city', 'region', 'postal_code',
    'country_code', 'currency_code', 'timezone', 'locale'
  )
  limit 1;
  if unknown_key is not null then
    raise exception 'Unsupported organization setting: %', unknown_key using errcode = '22023';
  end if;

  if not (settings ? 'name')
     or char_length(trim(coalesce(settings ->> 'name', ''))) not between 2 and 160 then
    raise exception 'Organization name must contain between 2 and 160 characters' using errcode = '22023';
  end if;
  if coalesce(settings ->> 'legal_name', '') <> '' and char_length(settings ->> 'legal_name') > 180 then
    raise exception 'Legal name is too long' using errcode = '22023';
  end if;

  normalized_email := nullif(lower(trim(settings ->> 'contact_email')), '');
  if normalized_email is not null and (
    char_length(normalized_email) > 254
    or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'Invalid organization contact email' using errcode = '22023';
  end if;

  if coalesce(settings ->> 'country_code', '') !~ '^[A-Z]{2}$'
     or coalesce(settings ->> 'currency_code', '') !~ '^[A-Z]{3}$'
     or coalesce(settings ->> 'locale', '') !~ '^[a-z]{2}(-[A-Z]{2})?$' then
    raise exception 'Invalid country, currency or locale code' using errcode = '22023';
  end if;

  next_timezone := settings ->> 'timezone';
  if next_timezone is null or char_length(next_timezone) not between 1 and 80
     or not exists (select 1 from pg_catalog.pg_timezone_names where name = next_timezone) then
    raise exception 'Unknown time zone' using errcode = '22023';
  end if;

  if exists (
    select 1 from jsonb_each_text(settings) item
    where item.key in ('contact_phone','address_line1','address_line2','city','region','postal_code')
      and char_length(item.value) > case item.key
        when 'contact_phone' then 40
        when 'address_line1' then 180
        when 'address_line2' then 180
        when 'city' then 100
        when 'region' then 100
        else 24
      end
  ) then
    raise exception 'An organization contact field exceeds its maximum length' using errcode = '22023';
  end if;

  select * into current_org
  from public.organizations
  where id = target_organization_id
  for update;
  if not found then
    raise exception 'Organization not found' using errcode = 'P0002';
  end if;

  changed_fields := array_remove(array[
    case when current_org.name is distinct from trim(settings ->> 'name') then 'name' end,
    case when current_org.legal_name is distinct from nullif(trim(settings ->> 'legal_name'), '') then 'legal_name' end,
    case when current_org.contact_email is distinct from normalized_email then 'contact_email' end,
    case when current_org.contact_phone is distinct from nullif(trim(settings ->> 'contact_phone'), '') then 'contact_phone' end,
    case when current_org.address_line1 is distinct from nullif(trim(settings ->> 'address_line1'), '') then 'address_line1' end,
    case when current_org.address_line2 is distinct from nullif(trim(settings ->> 'address_line2'), '') then 'address_line2' end,
    case when current_org.city is distinct from nullif(trim(settings ->> 'city'), '') then 'city' end,
    case when current_org.region is distinct from nullif(trim(settings ->> 'region'), '') then 'region' end,
    case when current_org.postal_code is distinct from nullif(trim(settings ->> 'postal_code'), '') then 'postal_code' end,
    case when current_org.country_code is distinct from settings ->> 'country_code' then 'country_code' end,
    case when current_org.currency_code is distinct from settings ->> 'currency_code' then 'currency_code' end,
    case when current_org.timezone is distinct from next_timezone then 'timezone' end,
    case when current_org.locale is distinct from settings ->> 'locale' then 'locale' end
  ], null);

  if cardinality(changed_fields) = 0 then
    return;
  end if;

  update public.organizations
  set name = trim(settings ->> 'name'),
      legal_name = nullif(trim(settings ->> 'legal_name'), ''),
      contact_email = normalized_email,
      contact_phone = nullif(trim(settings ->> 'contact_phone'), ''),
      address_line1 = nullif(trim(settings ->> 'address_line1'), ''),
      address_line2 = nullif(trim(settings ->> 'address_line2'), ''),
      city = nullif(trim(settings ->> 'city'), ''),
      region = nullif(trim(settings ->> 'region'), ''),
      postal_code = nullif(trim(settings ->> 'postal_code'), ''),
      country_code = settings ->> 'country_code',
      currency_code = settings ->> 'currency_code',
      timezone = next_timezone,
      locale = settings ->> 'locale'
  where id = target_organization_id;

  insert into public.audit_logs (
    organization_id, actor_user_id, action, entity_type, entity_id, metadata
  ) values (
    target_organization_id, actor_id, 'organization.settings_updated',
    'organization', target_organization_id,
    jsonb_build_object('changed_fields', coalesce(to_jsonb(changed_fields), '[]'::jsonb))
  );
end;
$$;

revoke all on function public.update_organization_settings(uuid, jsonb) from public;
grant execute on function public.update_organization_settings(uuid, jsonb) to authenticated;
