-- Prevent an active idempotency lease from executing the same contact creation twice.
-- Atomic contact creation + idempotency completion: no gap between resource commit and replay record.
create or replace function public.api_v1_create_business_contact_idempotent(
  p_secret_hash text,
  p_idempotency_key_hash text,
  p_request_hash text,
  p_kind text,
  p_display_name text,
  p_email text default null,
  p_phone text default null,
  p_tax_identifier text default null,
  p_address text default null
) returns table(state text, response_status integer, response_body jsonb)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_key public.organization_api_keys%rowtype;
  v_idempotency public.organization_api_idempotency%rowtype;
  v_contact public.business_contacts%rowtype;
  v_response jsonb;
  v_inserted boolean := false;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    or p_request_hash !~ '^[a-f0-9]{64}$'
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

  insert into public.organization_api_idempotency(
    api_key_id, organization_id, operation, idempotency_key_hash, request_hash
  ) values (v_key.id, v_key.organization_id, 'contacts.create', p_idempotency_key_hash, p_request_hash)
  on conflict (api_key_id, operation, idempotency_key_hash) do nothing
  returning true into v_inserted;

  select * into v_idempotency
  from public.organization_api_idempotency i
  where i.api_key_id = v_key.id and i.operation = 'contacts.create'
    and i.idempotency_key_hash = p_idempotency_key_hash
  for update;

  if coalesce(v_inserted, false)
    or v_idempotency.expires_at <= pg_catalog.now()
    or (v_idempotency.state = 'processing' and v_idempotency.lease_until <= pg_catalog.now()) then
    update public.organization_api_idempotency i
    set request_hash = p_request_hash, state = 'processing',
        response_status = null, response_body = null,
        lease_until = pg_catalog.now() + interval '2 minutes',
        expires_at = pg_catalog.now() + interval '24 hours',
        updated_at = pg_catalog.now()
    where i.id = v_idempotency.id;
  elsif v_idempotency.request_hash <> p_request_hash then
    return query select 'conflict'::text, null::integer, null::jsonb;
    return;
  elsif v_idempotency.state = 'completed' then
    return query select 'replay'::text, v_idempotency.response_status, v_idempotency.response_body;
    return;
  elsif v_idempotency.state = 'processing' then
    return query select 'processing'::text, null::integer, null::jsonb;
    return;
  end if;

  insert into public.business_contacts(
    organization_id, kind, display_name, email, phone, tax_identifier, address, created_by
  ) values (
    v_key.organization_id, p_kind, pg_catalog.btrim(p_display_name),
    nullif(pg_catalog.btrim(p_email), ''), nullif(pg_catalog.btrim(p_phone), ''),
    nullif(pg_catalog.btrim(p_tax_identifier), ''), nullif(pg_catalog.btrim(p_address), ''),
    v_key.created_by
  ) returning * into v_contact;

  insert into public.organization_api_events(
    organization_id, actor_user_id, api_key_id, event_type, resource_type, resource_id
  ) values (
    v_key.organization_id, v_key.created_by, v_key.id,
    'api.contact.created', 'business_contact', v_contact.id::text
  );

  v_response := pg_catalog.jsonb_build_object(
    'data', pg_catalog.jsonb_build_object(
      'id',v_contact.id,'kind',v_contact.kind,'display_name',v_contact.display_name,
      'email',v_contact.email,'phone',v_contact.phone,'tax_identifier',v_contact.tax_identifier,
      'address',v_contact.address,'created_at',v_contact.created_at,'updated_at',v_contact.updated_at
    )
  );

  update public.organization_api_idempotency i
  set state = 'completed', response_status = 201, response_body = v_response,
      lease_until = pg_catalog.now(), expires_at = pg_catalog.now() + interval '24 hours',
      updated_at = pg_catalog.now()
  where i.id = v_idempotency.id;

  return query select 'created'::text, 201, v_response;
end;
$function$;

revoke all on function public.api_v1_create_business_contact_idempotent(text,text,text,text,text,text,text,text,text) from public;
grant execute on function public.api_v1_create_business_contact_idempotent(text,text,text,text,text,text,text,text,text) to anon, authenticated;
