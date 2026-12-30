-- API v1 idempotency store. Responses are scoped to one key + operation + client key.
create table if not exists public.organization_api_idempotency (
  id uuid primary key default gen_random_uuid(),
  api_key_id uuid not null references public.organization_api_keys(id) on delete cascade,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  operation text not null check (char_length(operation) between 1 and 160),
  idempotency_key_hash text not null check (idempotency_key_hash ~ '^[a-f0-9]{64}$'),
  request_hash text not null check (request_hash ~ '^[a-f0-9]{64}$'),
  state text not null default 'processing' check (state in ('processing','completed')),
  response_status integer,
  response_body jsonb,
  lease_until timestamptz not null default (now() + interval '2 minutes'),
  expires_at timestamptz not null default (now() + interval '24 hours'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint organization_api_idempotency_key_unique unique(api_key_id, operation, idempotency_key_hash),
  constraint organization_api_idempotency_response_pair check (
    (state = 'processing' and response_status is null and response_body is null)
    or (state = 'completed' and response_status between 200 and 599 and response_body is not null)
  )
);
create index if not exists organization_api_idempotency_expiry_idx
  on public.organization_api_idempotency(expires_at);
alter table public.organization_api_idempotency enable row level security;
revoke all on public.organization_api_idempotency from public, anon, authenticated;

create or replace function public.api_v1_begin_idempotent_request(
  p_secret_hash text,
  p_required_scope text,
  p_operation text,
  p_idempotency_key_hash text,
  p_request_hash text
) returns table(state text, response_status integer, response_body jsonb)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_key public.organization_api_keys%rowtype;
  v_row public.organization_api_idempotency%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    or p_request_hash !~ '^[a-f0-9]{64}$'
    or p_operation is null or pg_catalog.char_length(p_operation) not between 1 and 160
    or p_required_scope not in ('documents:write','contacts:write','forms:write') then
    raise exception 'Invalid idempotency request' using errcode = '22023';
  end if;

  update public.organization_api_keys k set last_used_at = pg_catalog.now()
  where k.secret_hash = p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > pg_catalog.now())
    and p_required_scope = any(k.permissions)
  returning k.* into v_key;
  if not found then
    raise exception 'API key missing required scope' using errcode = '42501';
  end if;

  insert into public.organization_api_idempotency(
    api_key_id, organization_id, operation, idempotency_key_hash, request_hash
  ) values (
    v_key.id, v_key.organization_id, p_operation, p_idempotency_key_hash, p_request_hash
  ) on conflict (api_key_id, operation, idempotency_key_hash) do nothing;

  select * into v_row
  from public.organization_api_idempotency i
  where i.api_key_id = v_key.id
    and i.operation = p_operation
    and i.idempotency_key_hash = p_idempotency_key_hash
  for update;

  if v_row.expires_at <= pg_catalog.now() then
    update public.organization_api_idempotency i
    set request_hash = p_request_hash, state = 'processing',
        response_status = null, response_body = null,
        lease_until = pg_catalog.now() + interval '2 minutes',
        expires_at = pg_catalog.now() + interval '24 hours',
        updated_at = pg_catalog.now()
    where i.id = v_row.id;
    return query select 'claimed'::text, null::integer, null::jsonb;
    return;
  end if;

  if v_row.request_hash <> p_request_hash then
    return query select 'conflict'::text, null::integer, null::jsonb;
    return;
  end if;

  if v_row.state = 'completed' then
    return query select 'replay'::text, v_row.response_status, v_row.response_body;
    return;
  end if;

  if v_row.lease_until > pg_catalog.now() then
    return query select 'processing'::text, null::integer, null::jsonb;
    return;
  end if;

  update public.organization_api_idempotency i
  set lease_until = pg_catalog.now() + interval '2 minutes',
      expires_at = pg_catalog.now() + interval '24 hours',
      updated_at = pg_catalog.now()
  where i.id = v_row.id;
  return query select 'claimed'::text, null::integer, null::jsonb;
end;
$function$;

create or replace function public.api_v1_complete_idempotent_request(
  p_secret_hash text,
  p_operation text,
  p_idempotency_key_hash text,
  p_request_hash text,
  p_response_status integer,
  p_response_body jsonb
) returns boolean
language plpgsql security definer set search_path = ''
as $function$
declare
  v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_idempotency_key_hash !~ '^[a-f0-9]{64}$'
    or p_request_hash !~ '^[a-f0-9]{64}$'
    or p_response_status not between 200 and 599
    or p_response_body is null then
    raise exception 'Invalid idempotency completion' using errcode = '22023';
  end if;

  select k.* into v_key
  from public.organization_api_keys k
  where k.secret_hash = p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at > pg_catalog.now());
  if not found then raise exception 'Invalid API key' using errcode = '42501'; end if;

  update public.organization_api_idempotency i
  set state = 'completed', response_status = p_response_status,
      response_body = p_response_body, lease_until = pg_catalog.now(),
      updated_at = pg_catalog.now()
  where i.api_key_id = v_key.id
    and i.operation = p_operation
    and i.idempotency_key_hash = p_idempotency_key_hash
    and i.request_hash = p_request_hash
    and i.state = 'processing';

  return found;
end;
$function$;

revoke all on function public.api_v1_begin_idempotent_request(text,text,text,text,text) from public;
revoke all on function public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb) from public;
grant execute on function public.api_v1_begin_idempotent_request(text,text,text,text,text) to anon, authenticated;
grant execute on function public.api_v1_complete_idempotent_request(text,text,text,text,integer,jsonb) to anon, authenticated;

create or replace function public.purge_expired_api_idempotency()
returns bigint language plpgsql security definer set search_path = ''
as $function$
declare deleted_count bigint;
begin
  delete from public.organization_api_idempotency
  where expires_at < pg_catalog.now() - interval '1 day';
  get diagnostics deleted_count = row_count;
  return deleted_count;
end;
$function$;
revoke all on function public.purge_expired_api_idempotency() from public;
