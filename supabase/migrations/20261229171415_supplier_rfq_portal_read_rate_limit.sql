-- Bound read amplification on public supplier RFQ bearer-token portals.
-- The quota is shared by invitation resolution, message listing and attachment listing,
-- and enforced in SECURITY DEFINER RPCs so direct PostgREST calls cannot bypass it.

alter table public.supplier_rfq_invitation_links
  add column portal_read_window_started_at timestamptz,
  add column portal_read_window_count integer not null default 0
    check (portal_read_window_count >= 0);

create or replace function public.consume_supplier_rfq_portal_read_limit(target_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  link_row public.supplier_rfq_invitation_links%rowtype;
begin
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    return false;
  end if;

  select * into link_row
  from public.supplier_rfq_invitation_links l
  where l.token_hash = target_token_hash
    and l.revoked_at is null
    and l.expires_at > now()
  for update;

  if not found then
    return false;
  end if;

  if link_row.portal_read_window_started_at is null
    or link_row.portal_read_window_started_at <= now() - interval '1 hour' then
    update public.supplier_rfq_invitation_links
    set portal_read_window_started_at = now(),
        portal_read_window_count = 1
    where id = link_row.id;
    return true;
  end if;

  if link_row.portal_read_window_count >= 120 then
    return false;
  end if;

  update public.supplier_rfq_invitation_links
  set portal_read_window_count = portal_read_window_count + 1
  where id = link_row.id;

  return true;
end;
$function$;

revoke all on function public.consume_supplier_rfq_portal_read_limit(text)
  from public, anon, authenticated;
-- This helper is private to the trusted backend; client roles remain revoked.
grant execute on function public.consume_supplier_rfq_portal_read_limit(text) to service_role;

create or replace function public.resolve_supplier_rfq_invitation(target_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  link_row public.supplier_rfq_invitation_links%rowtype;
  rfq public.supplier_rfqs%rowtype;
  result jsonb;
begin
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    return null;
  end if;

  if not public.consume_supplier_rfq_portal_read_limit(target_token_hash) then
    return null;
  end if;

  select * into link_row
  from public.supplier_rfq_invitation_links l
  where l.token_hash = target_token_hash
    and l.revoked_at is null
    and l.expires_at > now()
  for update;

  if not found then
    return null;
  end if;

  select * into rfq
  from public.supplier_rfqs r
  where r.id = link_row.rfq_id
    and r.organization_id = link_row.organization_id
    and r.status = 'open'
    and (r.response_deadline is null or r.response_deadline >= current_date);

  if not found then
    return null;
  end if;

  select jsonb_build_object(
    'rfq_number', rfq.rfq_number,
    'title', rfq.title,
    'description', rfq.description,
    'currency', rfq.currency,
    'response_deadline', rfq.response_deadline,
    'organization_name', o.name,
    'supplier_name', c.display_name,
    'expires_at', link_row.expires_at,
    'has_submitted_quote', exists (
      select 1 from public.supplier_rfq_quotes q
      where q.rfq_id = rfq.id and q.supplier_contact_id = link_row.supplier_contact_id
    ),
    'lines', coalesce((
      select jsonb_agg(jsonb_build_object(
        'id', l.id, 'description', l.description,
        'quantity', l.quantity, 'unit_of_measure', l.unit_of_measure
      ) order by l.position)
      from public.supplier_rfq_lines l where l.rfq_id = rfq.id
    ), '[]'::jsonb)
  ) into result
  from public.organizations o
  join public.business_contacts c
    on c.id = link_row.supplier_contact_id
   and c.organization_id = link_row.organization_id
  where o.id = link_row.organization_id;

  update public.supplier_rfq_invitation_links
  set access_count = access_count + 1,
      last_accessed_at = now()
  where id = link_row.id;

  return result;
end;
$function$;

create or replace function public.list_supplier_rfq_messages_by_invitation(target_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  link_row public.supplier_rfq_invitation_links%rowtype;
  result jsonb;
begin
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    return '[]'::jsonb;
  end if;

  if not public.consume_supplier_rfq_portal_read_limit(target_token_hash) then
    return '[]'::jsonb;
  end if;

  select * into link_row
  from public.supplier_rfq_invitation_links
  where token_hash = target_token_hash
    and revoked_at is null
    and expires_at > now();

  if not found then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', m.id, 'sender_kind', m.sender_kind,
    'body', m.body, 'created_at', m.created_at
  ) order by m.created_at), '[]'::jsonb)
  into result
  from public.supplier_rfq_messages m
  where m.rfq_id = link_row.rfq_id
    and m.supplier_contact_id = link_row.supplier_contact_id;

  return result;
end;
$function$;

create or replace function public.list_supplier_rfq_attachments_by_invitation(target_token_hash text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  link_row public.supplier_rfq_invitation_links%rowtype;
  result jsonb;
begin
  if target_token_hash is null or target_token_hash !~ '^[0-9a-f]{64}$' then
    return '[]'::jsonb;
  end if;

  if not public.consume_supplier_rfq_portal_read_limit(target_token_hash) then
    return '[]'::jsonb;
  end if;

  select * into link_row
  from public.supplier_rfq_invitation_links
  where token_hash = target_token_hash
    and revoked_at is null
    and expires_at > now();

  if not found then
    return '[]'::jsonb;
  end if;

  select coalesce(jsonb_agg(jsonb_build_object(
    'id', a.id, 'name', a.original_name, 'mime_type', a.mime_type,
    'byte_size', a.byte_size, 'uploaded_at', a.uploaded_at
  ) order by a.uploaded_at), '[]'::jsonb)
  into result
  from public.supplier_rfq_attachments a
  where a.rfq_id = link_row.rfq_id
    and a.supplier_contact_id = link_row.supplier_contact_id;

  return result;
end;
$function$;
