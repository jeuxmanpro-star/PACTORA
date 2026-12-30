-- Versioned API v1: retrieve a form and its submissions with scoped credentials.
-- Every call validates the key, checks the scope, updates last_used_at and records an API event atomically.

create or replace function public.api_v1_get_organization_form(
  p_secret_hash text,p_form_id uuid
) returns table(
  id uuid,title text,description text,status text,public_slug text,
  form_schema jsonb,created_at timestamptz,updated_at timestamptz
)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$' or p_form_id is null then
    raise exception 'Invalid API request' using errcode='22023';
  end if;
  update public.organization_api_keys k set last_used_at=now()
  where k.secret_hash=p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at>now())
    and 'forms:read'=any(k.permissions)
  returning k.* into v_key;
  if not found then raise exception 'Invalid API key or missing forms:read permission' using errcode='42501'; end if;

  insert into public.organization_api_events(organization_id,api_key_id,event_type,resource_type,resource_id)
  values(v_key.organization_id,v_key.id,'api.form.retrieved','form',p_form_id::text);

  return query select f.id,f.title,f.description,f.status,f.public_slug,
    f.form_schema,f.created_at,f.updated_at
  from public.organization_forms f
  where f.id=p_form_id and f.organization_id=v_key.organization_id;
end;
$function$;

create or replace function public.api_v1_list_form_submissions(
  p_secret_hash text,p_form_id uuid,p_limit integer default 50,p_offset integer default 0
) returns table(id uuid,answers jsonb,submitted_at timestamptz,total_count bigint)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_key public.organization_api_keys%rowtype;
begin
  if p_secret_hash !~ '^[a-f0-9]{64}$' or p_form_id is null
    or p_limit<1 or p_limit>100 or p_offset<0 or p_offset>100000 then
    raise exception 'Invalid API request' using errcode='22023';
  end if;
  update public.organization_api_keys k set last_used_at=now()
  where k.secret_hash=p_secret_hash and k.revoked_at is null
    and (k.expires_at is null or k.expires_at>now())
    and 'forms:read'=any(k.permissions)
  returning k.* into v_key;
  if not found then raise exception 'Invalid API key or missing forms:read permission' using errcode='42501'; end if;
  if not exists(select 1 from public.organization_forms f
    where f.id=p_form_id and f.organization_id=v_key.organization_id) then
    raise exception 'Form not found' using errcode='P0002';
  end if;

  insert into public.organization_api_events(organization_id,api_key_id,event_type,resource_type,resource_id,metadata)
  values(v_key.organization_id,v_key.id,'api.form.submissions.listed','form',p_form_id::text,
    jsonb_build_object('limit',p_limit,'offset',p_offset));

  return query select s.id,s.answers,s.submitted_at,
    (select count(*) from public.organization_form_submissions count_s where count_s.form_id=p_form_id)
  from public.organization_form_submissions s
  where s.form_id=p_form_id
  order by s.submitted_at desc,s.id desc
  limit p_limit offset p_offset;
end;
$function$;

revoke all on function public.api_v1_get_organization_form(text,uuid) from public;
revoke all on function public.api_v1_list_form_submissions(text,uuid,integer,integer) from public;
grant execute on function public.api_v1_get_organization_form(text,uuid) to anon,authenticated;
grant execute on function public.api_v1_list_form_submissions(text,uuid,integer,integer) to anon,authenticated;
