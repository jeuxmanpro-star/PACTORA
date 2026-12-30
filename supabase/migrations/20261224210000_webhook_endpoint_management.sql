-- Owner/admin-managed webhook endpoints. Ciphertext is retained only for outbound signing.
create or replace function public.create_organization_webhook_endpoint(
  p_organization_id uuid,p_name text,p_endpoint_url text,p_secret_hash text,
  p_secret_ciphertext text,p_subscribed_events text[]
) returns table(id uuid,name text,endpoint_url text,subscribed_events text[],is_active boolean,created_at timestamptz)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
declare v_id uuid;
begin
  if auth.uid() is null
    or p_name is null or char_length(trim(p_name)) not between 1 and 100
    or p_endpoint_url is null or char_length(p_endpoint_url)>2048 or p_endpoint_url !~ '^https://'
    or p_secret_hash !~ '^[a-f0-9]{64}$'
    or p_secret_ciphertext is null or char_length(p_secret_ciphertext)>2048
    or p_subscribed_events is null or cardinality(p_subscribed_events)<1
    or not (p_subscribed_events <@ array['form.response.created','document.created','document.issued','payment.recorded','contract.updated']::text[]) then
    raise exception 'Invalid webhook endpoint parameters' using errcode='22023';
  end if;
  if not exists(select 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid()
      and m.status='active' and m.role in ('owner','admin')) then
    raise exception 'Not allowed' using errcode='42501';
  end if;
  insert into public.organization_webhook_endpoints(
    organization_id,name,endpoint_url,secret_hash,secret_ciphertext,subscribed_events,created_by
  ) values (
    p_organization_id,trim(p_name),p_endpoint_url,p_secret_hash,p_secret_ciphertext,p_subscribed_events,auth.uid()
  ) returning organization_webhook_endpoints.id into v_id;
  return query select e.id,e.name,e.endpoint_url,e.subscribed_events,e.is_active,e.created_at
    from public.organization_webhook_endpoints e where e.id=v_id;
end;
$function$;

create or replace function public.list_organization_webhook_endpoints(p_organization_id uuid)
returns table(id uuid,name text,endpoint_url text,subscribed_events text[],is_active boolean,created_at timestamptz,updated_at timestamptz)
language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  if auth.uid() is null or not exists(select 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid()
      and m.status='active' and m.role in ('owner','admin')) then
    raise exception 'Not allowed' using errcode='42501';
  end if;
  return query select e.id,e.name,e.endpoint_url,e.subscribed_events,e.is_active,e.created_at,e.updated_at
    from public.organization_webhook_endpoints e where e.organization_id=p_organization_id
    order by e.created_at desc;
end;
$function$;

create or replace function public.disable_organization_webhook_endpoint(p_organization_id uuid,p_endpoint_id uuid)
returns boolean language plpgsql security definer set search_path=pg_catalog,public
as $function$
begin
  if auth.uid() is null or not exists(select 1 from public.organization_memberships m
    where m.organization_id=p_organization_id and m.user_id=auth.uid()
      and m.status='active' and m.role in ('owner','admin')) then
    raise exception 'Not allowed' using errcode='42501';
  end if;
  update public.organization_webhook_endpoints set is_active=false,updated_at=now()
    where id=p_endpoint_id and organization_id=p_organization_id and is_active;
  return found;
end;
$function$;

revoke all on function public.create_organization_webhook_endpoint(uuid,text,text,text,text,text[]) from public, anon;
revoke all on function public.list_organization_webhook_endpoints(uuid) from public, anon;
revoke all on function public.disable_organization_webhook_endpoint(uuid,uuid) from public, anon;
grant execute on function public.create_organization_webhook_endpoint(uuid,text,text,text,text,text[]) to authenticated;
grant execute on function public.list_organization_webhook_endpoints(uuid) to authenticated;
grant execute on function public.disable_organization_webhook_endpoint(uuid,uuid) to authenticated;
