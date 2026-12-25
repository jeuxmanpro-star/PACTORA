-- API v1 contact creation through a scoped, audited database function.
create or replace function public.api_v1_create_business_contact(
  p_secret_hash text,
  p_kind text,
  p_display_name text,
  p_email text default null,
  p_phone text default null,
  p_tax_identifier text default null,
  p_address text default null
) returns table(
  id uuid, kind text, display_name text, email text, phone text,
  tax_identifier text, address text, created_at timestamptz, updated_at timestamptz
)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_key public.organization_api_keys%rowtype;
  v_contact_id uuid;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_kind not in ('customer','supplier','both')
    or p_display_name is null or pg_catalog.char_length(pg_catalog.btrim(p_display_name)) not between 2 and 180
    or (p_email is not null and pg_catalog.char_length(p_email) > 254)
    or (p_phone is not null and pg_catalog.char_length(p_phone) > 40)
    or (p_tax_identifier is not null and pg_catalog.char_length(p_tax_identifier) > 80)
    or (p_address is not null and pg_catalog.char_length(p_address) > 2000) then
    raise exception 'Invalid contact details' using errcode = '22023';
  end if;

  update public.organization_api_keys k set last_used_at = pg_catalog.now()
  where k.secret_hash = p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > pg_catalog.now())
    and 'contacts:write' = any(k.permissions)
  returning k.* into v_key;
  if not found then raise exception 'API key missing contacts:write permission' using errcode = '42501'; end if;

  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = v_key.organization_id
      and m.user_id = v_key.created_by and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then
    raise exception 'API key owner no longer has contact management access' using errcode = '42501';
  end if;

  insert into public.business_contacts(
    organization_id, kind, display_name, email, phone, tax_identifier, address, created_by
  ) values (
    v_key.organization_id, p_kind, pg_catalog.btrim(p_display_name),
    nullif(pg_catalog.btrim(p_email), ''), nullif(pg_catalog.btrim(p_phone), ''),
    nullif(pg_catalog.btrim(p_tax_identifier), ''), nullif(pg_catalog.btrim(p_address), ''),
    v_key.created_by
  ) returning business_contacts.id into v_contact_id;

  insert into public.organization_api_events(
    organization_id, actor_user_id, api_key_id, event_type, resource_type, resource_id
  ) values (
    v_key.organization_id, v_key.created_by, v_key.id,
    'api.contact.created', 'business_contact', v_contact_id::text
  );

  return query select c.id,c.kind,c.display_name,c.email,c.phone,c.tax_identifier,c.address,c.created_at,c.updated_at
  from public.business_contacts c where c.id = v_contact_id;
end;
$function$;

revoke all on function public.api_v1_create_business_contact(text,text,text,text,text,text,text) from public;
grant execute on function public.api_v1_create_business_contact(text,text,text,text,text,text,text) to anon, authenticated;
