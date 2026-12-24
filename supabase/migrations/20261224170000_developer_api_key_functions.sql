create or replace function public.create_organization_api_key(
  p_organization_id uuid,
  p_name text,
  p_key_prefix text,
  p_secret_hash text,
  p_permissions text[],
  p_expires_at timestamptz default null
) returns table(id uuid, name text, key_prefix text, permissions text[], expires_at timestamptz, created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public
as $function$
declare v_id uuid;
begin
  if auth.uid() is null or p_name is null or char_length(trim(p_name)) not between 1 and 100
    or p_key_prefix !~ '^[a-zA-Z0-9_-]{8,24}$'
    or p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_permissions is null
    or not (p_permissions <@ array['documents:read','documents:write','contacts:read','contacts:write','forms:read','forms:write','events:read']::text[]) then
    raise exception 'Invalid API key parameters' using errcode = '22023';
  end if;
  if not exists(select 1 from public.organization_memberships m where m.organization_id=p_organization_id
    and m.user_id=auth.uid() and m.status='active' and m.role in ('owner','admin')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  insert into public.organization_api_keys(organization_id,name,key_prefix,secret_hash,permissions,expires_at,created_by)
  values(p_organization_id,trim(p_name),p_key_prefix,p_secret_hash,p_permissions,p_expires_at,auth.uid())
  returning organization_api_keys.id into v_id;
  return query select k.id,k.name,k.key_prefix,k.permissions,k.expires_at,k.created_at
    from public.organization_api_keys k where k.id=v_id;
end;
$function$;

create or replace function public.revoke_organization_api_key(p_organization_id uuid,p_key_id uuid)
returns boolean language plpgsql security definer set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null or not exists(select 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid() and m.status='active' and m.role in ('owner','admin')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  update public.organization_api_keys set revoked_at=now()
    where id=p_key_id and organization_id=p_organization_id and revoked_at is null;
  return found;
end;
$function$;

create or replace function public.authenticate_organization_api_key(p_secret_hash text)
returns table(id uuid, organization_id uuid, permissions text[])
language plpgsql security definer set search_path = pg_catalog, public
as $function$
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$' then return; end if;
  return query update public.organization_api_keys k set last_used_at=now()
    where k.secret_hash=p_secret_hash and k.revoked_at is null
      and (k.expires_at is null or k.expires_at > now())
    returning k.id,k.organization_id,k.permissions;
end;
$function$;
revoke all on function public.create_organization_api_key(uuid,text,text,text,text[],timestamptz) from public;
revoke all on function public.revoke_organization_api_key(uuid,uuid) from public;
revoke all on function public.authenticate_organization_api_key(text) from public;
grant execute on function public.create_organization_api_key(uuid,text,text,text,text[],timestamptz) to authenticated;
grant execute on function public.revoke_organization_api_key(uuid,uuid) to authenticated;
grant execute on function public.authenticate_organization_api_key(text) to anon, authenticated;

create or replace function public.list_organization_api_keys(p_organization_id uuid)
returns table(id uuid,name text,key_prefix text,permissions text[],last_used_at timestamptz,expires_at timestamptz,revoked_at timestamptz,created_at timestamptz)
language plpgsql security definer set search_path = pg_catalog, public
as $function$
begin
  if auth.uid() is null or not exists(select 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid() and m.status='active' and m.role in ('owner','admin')) then
    raise exception 'Not allowed' using errcode = '42501';
  end if;
  return query select k.id,k.name,k.key_prefix,k.permissions,k.last_used_at,k.expires_at,k.revoked_at,k.created_at
    from public.organization_api_keys k where k.organization_id=p_organization_id order by k.created_at desc;
end;
$function$;
revoke all on function public.list_organization_api_keys(uuid) from public;
grant execute on function public.list_organization_api_keys(uuid) to authenticated;
