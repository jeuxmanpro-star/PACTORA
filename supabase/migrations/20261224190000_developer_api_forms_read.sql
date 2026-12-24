-- Versioned developer API: read published and draft forms with a scoped API key.
-- Authentication, scope enforcement, last-used timestamp and audit event happen atomically.
create or replace function public.api_v1_list_organization_forms(
  p_secret_hash text,
  p_limit integer default 50,
  p_offset integer default 0
) returns table(
  id uuid,
  title text,
  description text,
  status text,
  public_slug text,
  created_at timestamptz,
  updated_at timestamptz,
  total_count bigint
)
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_limit < 1 or p_limit > 100
    or p_offset < 0 or p_offset > 100000 then
    raise exception 'Invalid API request' using errcode = '22023';
  end if;

  update public.organization_api_keys k
    set last_used_at = now()
    where k.secret_hash = p_secret_hash
      and k.revoked_at is null
      and (k.expires_at is null or k.expires_at > now())
      and 'forms:read' = any(k.permissions)
    returning k.* into v_key;

  if not found then
    raise exception 'Invalid API key or missing forms:read permission' using errcode = '42501';
  end if;

  insert into public.organization_api_events(
    organization_id, api_key_id, event_type, resource_type, metadata
  ) values (
    v_key.organization_id, v_key.id, 'api.forms.listed', 'form',
    jsonb_build_object('limit', p_limit, 'offset', p_offset)
  );

  return query
    select f.id, f.title, f.description, f.status, f.public_slug,
      f.created_at, f.updated_at,
      (select count(*) from public.organization_forms count_f
       where count_f.organization_id = v_key.organization_id)
    from public.organization_forms f
    where f.organization_id = v_key.organization_id
    order by f.updated_at desc
    limit p_limit offset p_offset;
end;
$function$;

revoke all on function public.api_v1_list_organization_forms(text,integer,integer) from public;
grant execute on function public.api_v1_list_organization_forms(text,integer,integer) to anon, authenticated;
