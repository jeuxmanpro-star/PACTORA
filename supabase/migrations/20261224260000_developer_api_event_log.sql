-- Versioned API v1: expose only the authenticated key's organization's API event log.
create or replace function public.api_v1_list_events(
  p_secret_hash text,p_limit integer default 50,p_offset integer default 0
) returns table(
  id uuid,event_type text,resource_type text,resource_id text,metadata jsonb,created_at timestamptz,total_count bigint
)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$' or p_limit<1 or p_limit>100
    or p_offset<0 or p_offset>100000 then
    raise exception 'Invalid API request' using errcode='22023';
  end if;
  update public.organization_api_keys k set last_used_at=now()
  where k.secret_hash=p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at>now())
    and 'events:read'=any(k.permissions)
  returning k.* into v_key;
  if not found then raise exception 'Invalid API key or missing events:read permission' using errcode='42501'; end if;

  insert into public.organization_api_events(organization_id,api_key_id,event_type,resource_type,metadata)
  values(v_key.organization_id,v_key.id,'api.events.listed','api_event',jsonb_build_object('limit',p_limit,'offset',p_offset));

  return query select e.id,e.event_type,e.resource_type,e.resource_id,e.metadata,e.created_at,
    (select count(*) from public.organization_api_events count_e where count_e.organization_id=v_key.organization_id)
  from public.organization_api_events e
  where e.organization_id=v_key.organization_id
    and e.event_type <> 'api.events.listed'
  order by e.created_at desc,e.id desc
  limit p_limit offset p_offset;
end;
$function$;
revoke all on function public.api_v1_list_events(text,integer,integer) from public;
grant execute on function public.api_v1_list_events(text,integer,integer) to anon,authenticated;
