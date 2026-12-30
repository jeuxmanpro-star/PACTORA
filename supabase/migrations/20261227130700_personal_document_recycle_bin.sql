-- Personal vault recycle bin with a fixed 30-day recovery window.
-- Sharing is revoked at trash time; bytes remain private until an eligible purge.
alter table public.personal_documents
  add column if not exists status_before_trash text,
  add column if not exists trashed_at timestamptz,
  add column if not exists purge_after timestamptz;
alter table public.personal_documents
  drop constraint if exists personal_documents_status_check,
  drop constraint if exists personal_documents_archive_state,
  add constraint personal_documents_status_check
    check (status in ('active','archived','trashed','deletion_pending','deleted')),
  add constraint personal_documents_archive_state check (
    (status = 'active' and archived_at is null and status_before_trash is null and trashed_at is null and purge_after is null and deletion_started_at is null and deleted_at is null)
    or (status = 'archived' and archived_at is not null and status_before_trash is null and trashed_at is null and purge_after is null and deletion_started_at is null and deleted_at is null)
    or (status = 'trashed' and archived_at is null and status_before_trash in ('active','archived') and trashed_at is not null and purge_after > trashed_at and deletion_started_at is null and deleted_at is null)
    or (status = 'deletion_pending' and archived_at is null and status_before_trash in ('active','archived') and trashed_at is not null and purge_after > trashed_at and deletion_started_at is not null and deleted_at is null)
    or (status = 'deleted' and archived_at is null and status_before_trash in ('active','archived') and trashed_at is not null and purge_after > trashed_at and deletion_started_at is not null and deleted_at is not null)
    or (status = 'deletion_pending' and status_before_trash is null and trashed_at is null and purge_after is null and deletion_started_at is not null and deleted_at is null)
    or (status = 'deleted' and status_before_trash is null and trashed_at is null and purge_after is null and deletion_started_at is not null and deleted_at is not null)
  );
alter table public.personal_document_events
  drop constraint if exists personal_document_events_event_type_check,
  add constraint personal_document_events_event_type_check check (event_type in (
    'document.created','document.updated','document.archived','document.restored',
    'document.trashed','document.restored_from_trash',
    'document.deletion_started','document.deleted','version.uploaded'
  ));
create or replace function public.guard_personal_document_update()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare trusted boolean := coalesce(auth.jwt() ->> 'role','') = 'service_role';
begin
  if new.id is distinct from old.id or new.owner_user_id is distinct from old.owner_user_id or new.created_at is distinct from old.created_at then
    raise exception 'Personal document ownership and identity are immutable' using errcode = '23514';
  end if;
  if old.status = 'deleted' then raise exception 'A deleted personal document is immutable' using errcode = '55000'; end if;
  if old.status in ('active','archived') and new.status = 'trashed' and not trusted then
    raise exception 'Only the service role can move a personal document to trash' using errcode = '42501';
  end if;
  if old.status = 'trashed' and new.status in ('active','archived') then
    if not trusted then raise exception 'Only the service role can restore a personal document from trash' using errcode = '42501'; end if;
    if now() >= old.purge_after then raise exception 'The personal document recovery window has expired' using errcode = '55000'; end if;
    if new.status <> old.status_before_trash then raise exception 'A personal document must return to its previous state' using errcode = '23514'; end if;
  end if;
  if old.status = 'trashed' and new.status = 'deletion_pending' then
    if not trusted or now() < old.purge_after then raise exception 'Permanent deletion is available only after the recovery window' using errcode = '42501'; end if;
  end if;
  if old.status = 'deletion_pending' and (new.status <> 'deleted' or not trusted) then
    raise exception 'A pending deletion can only be finalized by the service role' using errcode = '42501';
  end if;
  if new.status = 'deletion_pending' and old.status <> 'trashed' then raise exception 'Permanent deletion must begin from the recycle bin' using errcode = '42501'; end if;
  if new.status = 'deleted' and (old.status <> 'deletion_pending' or not trusted) then raise exception 'Deletion must be prepared and finalized by the service role' using errcode = '42501'; end if;
  if old.status = 'archived' and new.status = 'active' then new.archived_at := null;
  elsif old.status = 'active' and new.status = 'archived' then new.archived_at := coalesce(new.archived_at, now());
  elsif old.status = 'trashed' and new.status = 'archived' then new.archived_at := coalesce(new.archived_at, now());
  elsif new.status in ('trashed','deletion_pending','deleted') then new.archived_at := null;
  elsif new.status = old.status then new.archived_at := old.archived_at;
  end if;
  if old.status in ('active','archived') and new.status = 'trashed' then
    new.status_before_trash := old.status;
    new.trashed_at := coalesce(new.trashed_at, now());
    new.purge_after := coalesce(new.purge_after, now() + interval '30 days');
    new.deletion_started_at := null; new.deleted_at := null;
  elsif old.status = 'trashed' and new.status in ('active','archived') then
    new.status_before_trash := null; new.trashed_at := null; new.purge_after := null;
  elsif old.status = 'trashed' and new.status = 'deletion_pending' then
    new.deletion_started_at := coalesce(new.deletion_started_at, now());
  end if;
  if new.status = old.status and (
    new.status_before_trash is distinct from old.status_before_trash or new.trashed_at is distinct from old.trashed_at
    or new.purge_after is distinct from old.purge_after or new.deletion_started_at is distinct from old.deletion_started_at
    or new.deleted_at is distinct from old.deleted_at
  ) and not trusted then
    raise exception 'Personal document retention metadata is server-managed' using errcode = '42501';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create or replace function public.audit_personal_document_change()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare action_name text;
begin
  if tg_op = 'INSERT' then action_name := 'document.created';
  elsif old.status in ('active','archived') and new.status = 'trashed' then action_name := 'document.trashed';
  elsif old.status = 'trashed' and new.status in ('active','archived') then action_name := 'document.restored_from_trash';
  elsif old.status = 'trashed' and new.status = 'deletion_pending' then action_name := 'document.deletion_started';
  elsif old.status in ('active','archived') and new.status = 'deletion_pending' then action_name := 'document.deletion_started';
  elsif old.status = 'deletion_pending' and new.status = 'deleted' then action_name := 'document.deleted';
  elsif old.status = 'active' and new.status = 'archived' then action_name := 'document.archived';
  elsif old.status = 'archived' and new.status = 'active' then action_name := 'document.restored';
  else action_name := 'document.updated';
  end if;
  insert into public.personal_document_events(owner_user_id,document_id,event_type,metadata)
  values (new.owner_user_id,new.id,action_name,
    case when action_name = 'document.trashed' then jsonb_build_object('recovery_days',30,'purge_after',new.purge_after)
      when action_name = 'document.deleted' then jsonb_build_object('retained_version_count',(select count(*) from public.personal_document_versions where document_id = new.id))
      else jsonb_build_object('title',new.title,'category',new.category,'expires_on',new.expires_on) end);
  return new;
end;
$$;
create or replace function public.trash_personal_document(p_owner_user_id uuid,p_document_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare document_row public.personal_documents%rowtype; share_row record;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then raise exception 'Service role required to move a personal document to trash' using errcode = '42501'; end if;
  select * into document_row from public.personal_documents where id=p_document_id and owner_user_id=p_owner_user_id for update;
  if not found then raise exception 'Personal document not found' using errcode = 'P0002'; end if;
  if document_row.status='trashed' then return jsonb_build_object('status','trashed','purge_after',document_row.purge_after); end if;
  if document_row.status not in ('active','archived') then raise exception 'This document cannot be moved to trash' using errcode = '55000'; end if;
  update public.personal_documents set status='trashed',status_before_trash=document_row.status,trashed_at=now(),
    purge_after=now()+interval '30 days',archived_at=null where id=p_document_id and owner_user_id=p_owner_user_id;
  for share_row in update public.personal_document_shares set revoked_at=now()
    where owner_user_id=p_owner_user_id and document_id=p_document_id and revoked_at is null
    returning id,owner_user_id,document_id
  loop
    insert into public.personal_document_share_events(share_id,owner_user_id,document_id,event_type)
    values (share_row.id,share_row.owner_user_id,share_row.document_id,'revoked');
  end loop;
  update public.personal_document_reminders set superseded_at=coalesce(superseded_at,now())
    where owner_user_id=p_owner_user_id and document_id=p_document_id and superseded_at is null;
  return jsonb_build_object('status','trashed','purge_after',now()+interval '30 days');
end;
$$;
revoke all on function public.trash_personal_document(uuid,uuid) from public,anon,authenticated;
grant execute on function public.trash_personal_document(uuid,uuid) to service_role;
create or replace function public.restore_personal_document_from_trash(p_owner_user_id uuid,p_document_id uuid)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare document_row public.personal_documents%rowtype;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then raise exception 'Service role required to restore a personal document' using errcode = '42501'; end if;
  select * into document_row from public.personal_documents where id=p_document_id and owner_user_id=p_owner_user_id for update;
  if not found then raise exception 'Personal document not found' using errcode = 'P0002'; end if;
  if document_row.status <> 'trashed' then raise exception 'Only a document in the recycle bin can be restored' using errcode = '55000'; end if;
  if now() >= document_row.purge_after then raise exception 'The 30-day recovery window has expired' using errcode = '55000'; end if;
  update public.personal_documents set status=document_row.status_before_trash,status_before_trash=null,trashed_at=null,purge_after=null
    where id=p_document_id and owner_user_id=p_owner_user_id;
  return document_row.status_before_trash;
end;
$$;
revoke all on function public.restore_personal_document_from_trash(uuid,uuid) from public,anon,authenticated;
grant execute on function public.restore_personal_document_from_trash(uuid,uuid) to service_role;
create or replace function public.prepare_personal_document_deletion(p_owner_user_id uuid,p_document_id uuid)
returns jsonb language plpgsql security definer set search_path = pg_catalog, public as $$
declare document_row public.personal_documents%rowtype; paths jsonb;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then raise exception 'Service role required for personal document deletion' using errcode = '42501'; end if;
  select * into document_row from public.personal_documents where id=p_document_id and owner_user_id=p_owner_user_id for update;
  if not found then raise exception 'Personal document not found' using errcode = 'P0002'; end if;
  if document_row.status='deleted' then return jsonb_build_object('status','deleted','storage_paths','[]'::jsonb); end if;
  if document_row.status='trashed' then
    if now()<document_row.purge_after then raise exception 'The 30-day recovery window is still open' using errcode = '55000'; end if;
    update public.personal_documents set status='deletion_pending',deletion_started_at=coalesce(deletion_started_at,now())
      where id=p_document_id and owner_user_id=p_owner_user_id;
  elsif document_row.status <> 'deletion_pending' then
    raise exception 'Only expired recycle-bin documents can be permanently deleted' using errcode = '55000';
  end if;
  select coalesce(jsonb_agg(o.name order by o.name),'[]'::jsonb) into paths from storage.objects o
    where o.bucket_id='pactora-personal-documents' and o.name like p_owner_user_id::text || '/' || p_document_id::text || '/%';
  return jsonb_build_object('status','deletion_pending','storage_paths',paths);
end;
$$;
revoke all on function public.prepare_personal_document_deletion(uuid,uuid) from public,anon,authenticated;
grant execute on function public.prepare_personal_document_deletion(uuid,uuid) to service_role;
