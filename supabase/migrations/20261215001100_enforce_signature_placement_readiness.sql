-- Enforce document placement readiness before any signer can view or sign.
-- The server UI is not the security boundary: direct invitation RPC calls are gated too.

-- A request is ready only when every signer has a required signature placement backed by a ready or archived asset.
create or replace function public.signature_request_has_required_placements(
  target_request_id uuid,
  target_organization_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.signature_signers s
    where s.signature_request_id = target_request_id
      and s.organization_id = target_organization_id
  )
  and not exists (
    select 1
    from public.signature_signers s
    where s.signature_request_id = target_request_id
      and s.organization_id = target_organization_id
      and not exists (
        select 1
        from public.signature_placements p
        join public.signature_assets a
          on a.id = p.asset_id and a.organization_id = p.organization_id
        where p.signature_request_id = s.signature_request_id
          and p.organization_id = s.organization_id
          and p.signer_id = s.id
          and p.placement_kind = 'signature'
          and p.required
          and a.asset_type = 'signature'
          and a.status in ('ready','archived')
      )
  );
$$;
revoke all on function public.signature_request_has_required_placements(uuid, uuid) from public;

create or replace function public.open_signature_invitation(raw_invitation_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  token_digest text;
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  document_row public.documents%rowtype;
  version_row public.document_versions%rowtype;
  waiting_count integer := 0;
  can_sign_now boolean := false;
  placements_ready boolean := false;
begin
  if raw_invitation_token is null
     or char_length(raw_invitation_token) < 32
     or char_length(raw_invitation_token) > 256
     or raw_invitation_token !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid invitation token' using errcode = '22023';
  end if;

  token_digest := encode(public.digest(raw_invitation_token, 'sha256'), 'hex');
  select s.* into signer_row
  from public.signature_signers s
  where s.invitation_token_hash = token_digest
    and s.signer_type = 'external'
  for update;

  if not found then
    raise exception 'Invitation is invalid or unavailable' using errcode = 'P0002';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = signer_row.signature_request_id
    and r.organization_id = signer_row.organization_id
  for share;

  if not found
     or request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;

  select d.* into document_row
  from public.documents d
  where d.id = request_row.document_id
    and d.organization_id = request_row.organization_id
    and d.status = 'active'
    and d.archived_at is null;
  if not found then
    raise exception 'The signed document is no longer available' using errcode = 'P0002';
  end if;

  select count(*) into waiting_count
  from public.signature_signers earlier
  where earlier.signature_request_id = signer_row.signature_request_id
    and earlier.organization_id = signer_row.organization_id
    and earlier.signing_order < signer_row.signing_order
    and earlier.status <> 'signed';

  placements_ready := public.signature_request_has_required_placements(
    signer_row.signature_request_id, signer_row.organization_id
  );
  can_sign_now := waiting_count = 0 and placements_ready;

  if can_sign_now then
    select v.* into version_row
    from public.document_versions v
    where v.id = request_row.document_version_id
      and v.document_id = request_row.document_id
      and v.organization_id = request_row.organization_id
      and v.checksum_sha256 = request_row.document_sha256;
    if not found then
      raise exception 'The immutable document version could not be verified' using errcode = '23514';
    end if;

  end if;

  return jsonb_build_object(
    'document_title', document_row.title,
    'document_sha256', case when can_sign_now then request_row.document_sha256 else null end,
    'signer_display_name', signer_row.display_name,
    'signer_status', signer_row.status,
    'request_expires_at', request_row.expires_at,
    'can_sign_now', can_sign_now,
    'placements_ready', placements_ready,
    'waiting_for_signers_count', waiting_count
  );
end;
$$;

revoke all on function public.open_signature_invitation(text) from public;
grant execute on function public.open_signature_invitation(text) to anon, authenticated;


create or replace function public.get_signature_invitation_document(raw_invitation_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  token_digest text;
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  version_row public.document_versions%rowtype;
  document_row public.documents%rowtype;
begin
  if raw_invitation_token is null
     or char_length(raw_invitation_token) < 32
     or char_length(raw_invitation_token) > 256
     or raw_invitation_token !~ '^[A-Za-z0-9_-]+$' then
    raise exception 'Invalid invitation token' using errcode = '22023';
  end if;

  token_digest := encode(public.digest(raw_invitation_token, 'sha256'), 'hex');
  select s.* into signer_row
  from public.signature_signers s
  where s.invitation_token_hash = token_digest
    and s.signer_type = 'external'
  for share;

  if not found then
    raise exception 'Invitation is invalid or unavailable' using errcode = 'P0002';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = signer_row.signature_request_id
    and r.organization_id = signer_row.organization_id;

  if not found
     or request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;

  if not public.signature_request_has_required_placements(
    signer_row.signature_request_id, signer_row.organization_id
  ) then
    raise exception 'Required signature placements are not configured yet' using errcode = '55000';
  end if;

  if exists (
    select 1
    from public.signature_signers earlier
    where earlier.signature_request_id = signer_row.signature_request_id
      and earlier.organization_id = signer_row.organization_id
      and earlier.signing_order < signer_row.signing_order
      and earlier.status <> 'signed'
  ) then
    raise exception 'Earlier signers must complete before this document can be accessed'
      using errcode = '55000';
  end if;

  select d.* into document_row
  from public.documents d
  where d.id = request_row.document_id
    and d.organization_id = request_row.organization_id
    and d.status = 'active'
    and d.archived_at is null;
  if not found then
    raise exception 'The signed document is no longer available' using errcode = 'P0002';
  end if;

  select v.* into version_row
  from public.document_versions v
  where v.id = request_row.document_version_id
    and v.document_id = request_row.document_id
    and v.organization_id = request_row.organization_id
    and v.checksum_sha256 = request_row.document_sha256;

  if not found then
    raise exception 'The immutable document version could not be verified' using errcode = '23514';
  end if;

  return jsonb_build_object(
    'document_storage_path', version_row.storage_path,
    'document_mime_type', version_row.mime_type,
    'document_filename', version_row.original_filename,
    'document_sha256', version_row.checksum_sha256
  );
end;
$$;

revoke all on function public.get_signature_invitation_document(text) from public, anon, authenticated;
grant execute on function public.get_signature_invitation_document(text) to service_role;


-- The workflow order and recipient identity must be unique within one request,
-- even when a future server action or an authenticated manager calls the RPC directly.
create unique index if not exists signature_signers_request_order_uidx
  on public.signature_signers(signature_request_id, signing_order);

create unique index if not exists signature_signers_request_email_uidx
  on public.signature_signers(signature_request_id, lower(email));
-- Only the server document route may mark an invitation viewed, after downloading and hashing the exact PDF bytes.
create or replace function public.mark_signature_invitation_document_viewed(raw_invitation_token text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  token_digest text;
  signer_row public.signature_signers%rowtype;
  request_row public.signature_requests%rowtype;
  version_row public.document_versions%rowtype;
  document_row public.documents%rowtype;
  waiting_count integer := 0;
begin
  if raw_invitation_token is null
     or char_length(raw_invitation_token) < 32
     or char_length(raw_invitation_token) > 256
     or raw_invitation_token !~ '^[A-Za-z0-9_-]+ using errcode = '22023';
  end if;

  token_digest := encode(public.digest(raw_invitation_token, 'sha256'), 'hex');
  select s.* into signer_row
  from public.signature_signers s
  where s.invitation_token_hash = token_digest
    and s.signer_type = 'external'
  for update;

  if not found then
    raise exception 'Invitation is invalid or unavailable' using errcode = 'P0002';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = signer_row.signature_request_id
    and r.organization_id = signer_row.organization_id
  for update;

  if not found
     or request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;

  if not public.signature_request_has_required_placements(
    signer_row.signature_request_id, signer_row.organization_id
  ) then
    raise exception 'Required signature placements are not configured yet' using errcode = '55000';
  end if;

  select count(*) into waiting_count
  from public.signature_signers earlier
  where earlier.signature_request_id = signer_row.signature_request_id
    and earlier.organization_id = signer_row.organization_id
    and earlier.signing_order < signer_row.signing_order
    and earlier.status <> 'signed';
  if waiting_count > 0 then
    raise exception 'Earlier signers must complete before this document can be viewed'
      using errcode = '55000';
  end if;

  select d.* into document_row
  from public.documents d
  where d.id = request_row.document_id
    and d.organization_id = request_row.organization_id
    and d.status = 'active'
    and d.archived_at is null;
  if not found then
    raise exception 'The signed document is no longer available' using errcode = 'P0002';
  end if;

  select v.* into version_row
  from public.document_versions v
  where v.id = request_row.document_version_id
    and v.document_id = request_row.document_id
    and v.organization_id = request_row.organization_id
    and v.checksum_sha256 = request_row.document_sha256;
  if not found then
    raise exception 'The immutable document version could not be verified' using errcode = '23514';
  end if;

  if signer_row.status = 'pending' then
    perform set_config('pactora.signature_document_verified', 'true', true);
    update public.signature_signers
    set status = 'viewed'
    where id = signer_row.id;
    insert into public.signature_events(
      organization_id, signature_request_id, signer_id, event_type, metadata
    ) values (
      signer_row.organization_id, signer_row.signature_request_id, signer_row.id,
      'signature_invitation.viewed',
      jsonb_build_object('channel','verified_private_document_route','document_sha256',request_row.document_sha256)
    );
  end if;

  return jsonb_build_object(
    'signer_status', 'viewed',
    'document_sha256', request_row.document_sha256
  );
end;
$$;
revoke all on function public.mark_signature_invitation_document_viewed(text) from public, anon, authenticated;
grant execute on function public.mark_signature_invitation_document_viewed(text) to service_role;

-- Prevent direct RPC callers from viewing/signing around the placement gate.
create or replace function public.guard_signature_signer_placement_readiness()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status in ('viewed','signed')
     and old.status in ('pending','viewed') then
    if not public.signature_request_has_required_placements(
      new.signature_request_id, new.organization_id
    ) then
      raise exception 'Required signature placements must be configured before invitation access or signing'
        using errcode = '55000';
    end if;

    if new.status = 'viewed' and old.status = 'pending'
       and current_setting('pactora.signature_document_verified', true) is distinct from 'true' then
      raise exception 'The private PDF must be downloaded and verified before the invitation is marked viewed'
        using errcode = '55000';
    end if;

    if new.status = 'viewed' and old.status = 'pending'
       and current_setting('pactora.signature_document_verified', true) is distinct from 'true' then
      raise exception 'The private PDF must be downloaded and verified before the invitation is marked viewed'
        using errcode = '55000';
    end if;

    if new.status = 'viewed' and old.status = 'pending' and exists (
      select 1
      from public.signature_signers earlier
      where earlier.signature_request_id = new.signature_request_id
        and earlier.organization_id = new.organization_id
        and earlier.signing_order < new.signing_order
        and earlier.status <> 'signed'
    ) then
      raise exception 'Earlier signers must complete before this invitation can be viewed'
        using errcode = '55000';
    end if;

    if new.status = 'signed' and old.status = 'pending' then
      raise exception 'The invitation document must be opened before signing'
        using errcode = '55000';
    end if;

    if new.status = 'signed' and exists (
      select 1
      from public.signature_signers earlier
      where earlier.signature_request_id = new.signature_request_id
        and earlier.organization_id = new.organization_id
        and earlier.signing_order < new.signing_order
        and earlier.status <> 'signed'
    ) then
      raise exception 'Earlier signers must complete before this signer can sign'
        using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_signature_signer_placement_readiness() from public;
drop trigger if exists signature_signers_placement_readiness_guard on public.signature_signers;
create trigger signature_signers_placement_readiness_guard
before update of status on public.signature_signers
for each row execute function public.guard_signature_signer_placement_readiness();
 then
    raise exception 'Invalid invitation token' using errcode = '22023';
  end if;

  token_digest := encode(public.digest(raw_invitation_token, 'sha256'), 'hex');
  select s.* into signer_row
  from public.signature_signers s
  where s.invitation_token_hash = token_digest
    and s.signer_type = 'external'
  for update;

  if not found then
    raise exception 'Invitation is invalid or unavailable' using errcode = 'P0002';
  end if;

  select r.* into request_row
  from public.signature_requests r
  where r.id = signer_row.signature_request_id
    and r.organization_id = signer_row.organization_id
  for update;

  if not found
     or request_row.status not in ('pending','partially_signed')
     or request_row.expires_at <= now()
     or signer_row.invitation_expires_at <= now()
     or signer_row.status not in ('pending','viewed') then
    raise exception 'Invitation has expired or is no longer actionable' using errcode = '55000';
  end if;

  if not public.signature_request_has_required_placements(
    signer_row.signature_request_id, signer_row.organization_id
  ) then
    raise exception 'Required signature placements are not configured yet' using errcode = '55000';
  end if;

  select count(*) into waiting_count
  from public.signature_signers earlier
  where earlier.signature_request_id = signer_row.signature_request_id
    and earlier.organization_id = signer_row.organization_id
    and earlier.signing_order < signer_row.signing_order
    and earlier.status <> 'signed';
  if waiting_count > 0 then
    raise exception 'Earlier signers must complete before this document can be viewed'
      using errcode = '55000';
  end if;

  select d.* into document_row
  from public.documents d
  where d.id = request_row.document_id
    and d.organization_id = request_row.organization_id
    and d.status = 'active'
    and d.archived_at is null;
  if not found then
    raise exception 'The signed document is no longer available' using errcode = 'P0002';
  end if;

  select v.* into version_row
  from public.document_versions v
  where v.id = request_row.document_version_id
    and v.document_id = request_row.document_id
    and v.organization_id = request_row.organization_id
    and v.checksum_sha256 = request_row.document_sha256;
  if not found then
    raise exception 'The immutable document version could not be verified' using errcode = '23514';
  end if;

  if signer_row.status = 'pending' then
    perform set_config('pactora.signature_document_verified', 'true', true);
    update public.signature_signers
    set status = 'viewed'
    where id = signer_row.id;
    insert into public.signature_events(
      organization_id, signature_request_id, signer_id, event_type, metadata
    ) values (
      signer_row.organization_id, signer_row.signature_request_id, signer_row.id,
      'signature_invitation.viewed',
      jsonb_build_object('channel','verified_private_document_route','document_sha256',request_row.document_sha256)
    );
  end if;

  return jsonb_build_object(
    'signer_status', 'viewed',
    'document_sha256', request_row.document_sha256
  );
end;
$$;
revoke all on function public.mark_signature_invitation_document_viewed(text) from public, anon, authenticated;
grant execute on function public.mark_signature_invitation_document_viewed(text) to service_role;

-- Prevent direct RPC callers from viewing/signing around the placement gate.
create or replace function public.guard_signature_signer_placement_readiness()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if new.status in ('viewed','signed')
     and old.status in ('pending','viewed') then
    if not public.signature_request_has_required_placements(
      new.signature_request_id, new.organization_id
    ) then
      raise exception 'Required signature placements must be configured before invitation access or signing'
        using errcode = '55000';
    end if;

    if new.status = 'viewed' and old.status = 'pending'
       and current_setting('pactora.signature_document_verified', true) is distinct from 'true' then
      raise exception 'The private PDF must be downloaded and verified before the invitation is marked viewed'
        using errcode = '55000';
    end if;

    if new.status = 'viewed' and old.status = 'pending'
       and current_setting('pactora.signature_document_verified', true) is distinct from 'true' then
      raise exception 'The private PDF must be downloaded and verified before the invitation is marked viewed'
        using errcode = '55000';
    end if;

    if new.status = 'viewed' and old.status = 'pending' and exists (
      select 1
      from public.signature_signers earlier
      where earlier.signature_request_id = new.signature_request_id
        and earlier.organization_id = new.organization_id
        and earlier.signing_order < new.signing_order
        and earlier.status <> 'signed'
    ) then
      raise exception 'Earlier signers must complete before this invitation can be viewed'
        using errcode = '55000';
    end if;

    if new.status = 'signed' and old.status = 'pending' then
      raise exception 'The invitation document must be opened before signing'
        using errcode = '55000';
    end if;

    if new.status = 'signed' and exists (
      select 1
      from public.signature_signers earlier
      where earlier.signature_request_id = new.signature_request_id
        and earlier.organization_id = new.organization_id
        and earlier.signing_order < new.signing_order
        and earlier.status <> 'signed'
    ) then
      raise exception 'Earlier signers must complete before this signer can sign'
        using errcode = '55000';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_signature_signer_placement_readiness() from public;
drop trigger if exists signature_signers_placement_readiness_guard on public.signature_signers;
create trigger signature_signers_placement_readiness_guard
before update of status on public.signature_signers
for each row execute function public.guard_signature_signer_placement_readiness();
