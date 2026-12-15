-- Complete the signature-request lifecycle without allowing client-side status edits.
create or replace function public.decline_signature_request(
  target_signing_token text,
  target_reason text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, extensions
as $$
declare
  matched_request public.signature_requests%rowtype;
  reason_text text := nullif(btrim(target_reason), '');
begin
  if target_signing_token is null
     or char_length(target_signing_token) <> 64
     or target_signing_token !~ '^[a-f0-9]{64}$'
     or (reason_text is not null and char_length(reason_text) > 500) then
    raise exception 'Invalid decline request' using errcode = '22023';
  end if;

  update public.signature_requests
  set status = 'declined', declined_at = now()
  where signing_token_hash = encode(digest(target_signing_token, 'sha256'), 'hex')
    and status = 'pending'
    and expires_at > now()
  returning * into matched_request;

  if not found then
    raise exception 'Signature request is unavailable, expired or already completed' using errcode = 'P0002';
  end if;

  insert into public.signature_events(signature_request_id, organization_id, event_type, details)
  values (
    matched_request.id, matched_request.organization_id, 'request.declined',
    case when reason_text is null then '{}'::jsonb
      else jsonb_build_object('reason', reason_text) end
  );

  return matched_request.id;
end;
$$;

revoke all on function public.decline_signature_request(text,text) from public;
grant execute on function public.decline_signature_request(text,text) to anon, authenticated;

create or replace function public.cancel_signature_request(target_request_id uuid)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  matched_request public.signature_requests%rowtype;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  select * into matched_request
  from public.signature_requests
  where id = target_request_id
  for update;

  if not found then
    raise exception 'Signature request was not found' using errcode = 'P0002';
  end if;
  if not public.can_manage_org(matched_request.organization_id) then
    raise exception 'A manager role is required to cancel this request' using errcode = '42501';
  end if;

  update public.signature_requests
  set status = 'cancelled'
  where id = target_request_id
    and status = 'pending'
    and expires_at > now()
  returning * into matched_request;

  if not found then
    raise exception 'Only a pending, unexpired request can be cancelled' using errcode = 'P0002';
  end if;

  insert into public.signature_events(signature_request_id, organization_id, event_type, actor_user_id)
  values (matched_request.id, matched_request.organization_id, 'request.cancelled', auth.uid());

  return matched_request.id;
end;
$$;

revoke all on function public.cancel_signature_request(uuid) from public;
grant execute on function public.cancel_signature_request(uuid) to authenticated;

create or replace function public.expire_signature_requests(target_limit integer default 100)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  expired_count integer;
begin
  if target_limit is null or target_limit < 1 or target_limit > 500 then
    raise exception 'Expiry batch size must be between 1 and 500' using errcode = '22023';
  end if;

  with candidates as (
    select id
    from public.signature_requests
    where status = 'pending' and expires_at <= now()
    order by expires_at, id
    for update skip locked
    limit target_limit
  ), changed as (
    update public.signature_requests r
    set status = 'expired'
    from candidates c
    where r.id = c.id
    returning r.id, r.organization_id
  )
  insert into public.signature_events(signature_request_id, organization_id, event_type, details)
  select id, organization_id, 'request.expired', jsonb_build_object('expired_at', now())
  from changed;

  get diagnostics expired_count = row_count;
  return expired_count;
end;
$$;

revoke all on function public.expire_signature_requests(integer) from public, anon, authenticated;
grant execute on function public.expire_signature_requests(integer) to service_role;
