-- Personal document retention and permanent content deletion.
-- File bytes are purged; immutable version fingerprints and audit tombstones remain.

alter table public.personal_documents
  drop constraint if exists personal_documents_status_check,
  drop constraint if exists personal_documents_archive_state,
  add column if not exists deletion_started_at timestamptz,
  add column if not exists deleted_at timestamptz;

alter table public.personal_documents
  add constraint personal_documents_status_check
    check (status in ('active','archived','deletion_pending','deleted')),
  add constraint personal_documents_archive_state
    check (
      (status = 'active' and archived_at is null and deletion_started_at is null and deleted_at is null)
      or (status = 'archived' and archived_at is not null and deletion_started_at is null and deleted_at is null)
      or (status = 'deletion_pending' and archived_at is null and deletion_started_at is not null and deleted_at is null)
      or (status = 'deleted' and archived_at is null and deletion_started_at is not null and deleted_at is not null)
    );

alter table public.personal_document_events
  drop constraint if exists personal_document_events_event_type_check,
  add constraint personal_document_events_event_type_check
    check (event_type in (
      'document.created','document.updated','document.archived','document.restored',
      'document.deletion_started','document.deleted','version.uploaded'
    ));

create or replace function public.guard_personal_document_update()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
begin
  if new.id is distinct from old.id
    or new.owner_user_id is distinct from old.owner_user_id
    or new.created_at is distinct from old.created_at then
    raise exception 'Personal document ownership and identity are immutable' using errcode = '23514';
  end if;

  if old.status = 'deleted' then
    raise exception 'A deleted personal document is immutable' using errcode = '55000';
  end if;
  if old.status = 'deletion_pending'
    and (new.status <> 'deleted' or coalesce(auth.jwt() ->> 'role','') <> 'service_role') then
    raise exception 'A pending deletion can only be finalized by the service role' using errcode = '42501';
  end if;
  if new.status = 'deletion_pending' and (
    old.status not in ('active','archived')
    or coalesce(auth.jwt() ->> 'role','') <> 'service_role'
  ) then
    raise exception 'Only the service role can prepare a personal document deletion' using errcode = '42501';
  end if;
  if new.status = 'deleted' and (
    old.status <> 'deletion_pending'
    or coalesce(auth.jwt() ->> 'role','') <> 'service_role'
  ) then
    raise exception 'Deletion must be prepared and finalized by the service role' using errcode = '42501';
  end if;

  if old.status = 'archived' and new.status = 'active' then
    new.archived_at := null;
  elsif old.status = 'active' and new.status = 'archived' then
    new.archived_at := coalesce(new.archived_at, now());
  elsif new.status in ('deletion_pending','deleted') then
    new.archived_at := null;
  elsif new.status = old.status then
    new.archived_at := old.archived_at;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.audit_personal_document_change()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare action_name text;
begin
  if tg_op = 'INSERT' then
    action_name := 'document.created';
  elsif old.status in ('active','archived') and new.status = 'deletion_pending' then
    action_name := 'document.deletion_started';
  elsif old.status = 'deletion_pending' and new.status = 'deleted' then
    action_name := 'document.deleted';
  elsif old.status = 'active' and new.status = 'archived' then
    action_name := 'document.archived';
  elsif old.status = 'archived' and new.status = 'active' then
    action_name := 'document.restored';
  else
    action_name := 'document.updated';
  end if;
  insert into public.personal_document_events(owner_user_id,document_id,event_type,metadata)
  values (
    new.owner_user_id,new.id,action_name,
    case when action_name = 'document.deleted'
      then jsonb_build_object('retained_version_count',
        (select count(*) from public.personal_document_versions where document_id = new.id))
      else jsonb_build_object('title',new.title,'category',new.category,'expires_on',new.expires_on)
    end
  );
  return new;
end;
$$;

create or replace function public.prepare_personal_document_deletion(
  p_owner_user_id uuid,
  p_document_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  document_row public.personal_documents%rowtype;
  paths jsonb;
  share_row record;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required for personal document deletion' using errcode = '42501';
  end if;
  if p_owner_user_id is null or p_document_id is null then
    raise exception 'Owner and document are required' using errcode = '22023';
  end if;

  select * into document_row
  from public.personal_documents
  where id = p_document_id and owner_user_id = p_owner_user_id
  for update;
  if not found then
    raise exception 'Personal document not found' using errcode = 'P0002';
  end if;
  if document_row.status = 'deleted' then
    return jsonb_build_object('status','deleted','storage_paths','[]'::jsonb);
  end if;
  if document_row.status in ('active','archived') then
    update public.personal_documents
      set status = 'deletion_pending', archived_at = null, deletion_started_at = coalesce(deletion_started_at,now())
    where id = p_document_id and owner_user_id = p_owner_user_id;
  end if;

  for share_row in
    update public.personal_document_shares
      set revoked_at = now()
      where owner_user_id = p_owner_user_id
        and document_id = p_document_id
        and revoked_at is null
      returning id, owner_user_id, document_id
  loop
    insert into public.personal_document_share_events(share_id,owner_user_id,document_id,event_type)
    values (share_row.id,share_row.owner_user_id,share_row.document_id,'revoked');
  end loop;

  update public.personal_document_reminders
    set superseded_at = coalesce(superseded_at,now())
    where owner_user_id = p_owner_user_id
      and document_id = p_document_id
      and superseded_at is null;

  -- Include unregistered orphan objects too, not only rows in the immutable version ledger.
  select coalesce(jsonb_agg(o.name order by o.name), '[]'::jsonb)
    into paths
  from storage.objects o
  where o.bucket_id = 'pactora-personal-documents'
    and o.name like p_owner_user_id::text || '/' || p_document_id::text || '/%';

  return jsonb_build_object('status','deletion_pending','storage_paths',paths);
end;
$$;
revoke all on function public.prepare_personal_document_deletion(uuid,uuid) from public, anon, authenticated;
grant execute on function public.prepare_personal_document_deletion(uuid,uuid) to service_role;

create or replace function public.complete_personal_document_deletion(
  p_owner_user_id uuid,
  p_document_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  document_row public.personal_documents%rowtype;
  remaining_objects bigint;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required for personal document deletion' using errcode = '42501';
  end if;

  select * into document_row
  from public.personal_documents
  where id = p_document_id and owner_user_id = p_owner_user_id
  for update;
  if not found then
    raise exception 'Personal document not found' using errcode = 'P0002';
  end if;
  if document_row.status = 'deleted' then
    return;
  end if;
  if document_row.status <> 'deletion_pending' then
    raise exception 'Deletion has not been prepared' using errcode = '55000';
  end if;

  select count(*) into remaining_objects
  from storage.objects
  where bucket_id = 'pactora-personal-documents'
    and name like p_owner_user_id::text || '/' || p_document_id::text || '/%';
  if remaining_objects > 0 then
    raise exception 'Storage cleanup incomplete: % object(s) remain', remaining_objects
      using errcode = '55000';
  end if;

  update public.personal_documents
  set status = 'deleted',
      title = 'Document supprimé',
      category = 'other',
      description = null,
      expires_on = null,
      deleted_at = now()
  where id = p_document_id and owner_user_id = p_owner_user_id;
end;
$$;
revoke all on function public.complete_personal_document_deletion(uuid,uuid) from public, anon, authenticated;
grant execute on function public.complete_personal_document_deletion(uuid,uuid) to service_role;
