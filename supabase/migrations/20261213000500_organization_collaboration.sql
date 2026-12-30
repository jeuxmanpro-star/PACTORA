-- Organization collaboration: one-time invitations and controlled membership lifecycle.
-- Apply after 20261213000400_contact_lifecycle_audit.sql.

create table public.organization_invitations (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete cascade,
  invited_email text not null,
  invited_role text not null,
  token_hash text not null unique,
  status text not null default 'pending',
  invited_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  accepted_at timestamptz,
  revoked_at timestamptz,
  constraint organization_invitations_email check (
    char_length(invited_email) between 3 and 254
    and invited_email = lower(trim(invited_email))
    and invited_email ~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ),
  constraint organization_invitations_role check (invited_role in ('manager', 'member', 'viewer')),
  constraint organization_invitations_hash check (token_hash ~ '^[a-f0-9]{64}$'),
  constraint organization_invitations_status check (status in ('pending', 'accepted', 'revoked', 'expired')),
  constraint organization_invitations_expiry check (expires_at > created_at),
  constraint organization_invitations_acceptance check (
    (status = 'accepted' and accepted_at is not null)
    or (status <> 'accepted' and accepted_at is null)
  ),
  constraint organization_invitations_revocation check (
    (status = 'revoked' and revoked_at is not null)
    or (status <> 'revoked' and revoked_at is null)
  )
);

create unique index organization_invitations_one_pending_email
  on public.organization_invitations (organization_id, invited_email)
  where status = 'pending';
create index organization_invitations_org_recent
  on public.organization_invitations (organization_id, created_at desc);

alter table public.organization_invitations enable row level security;
grant select on public.organization_invitations to authenticated;

create policy "organization_invitations_select_admins"
on public.organization_invitations for select to authenticated
using (public.is_org_admin(organization_id));

-- Permit members of the same organization to see only colleagues' public profile fields.
-- The profile table contains display_name/avatar_path only; credentials remain in Auth.
create policy "profiles_select_org_colleagues"
on public.profiles for select to authenticated
using (
  exists (
    select 1
    from public.organization_memberships colleague
    where colleague.user_id = profiles.user_id
      and colleague.status = 'active'
      and public.is_org_member(colleague.organization_id)
  )
);

create or replace function public.create_org_invitation(
  target_organization_id uuid,
  target_email text,
  target_role text,
  target_token_hash text
)
returns table(invitation_id uuid, invitation_expires_at timestamptz)
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  normalized_email text := lower(trim(target_email));
  current_membership_status text;
  new_invitation_id uuid;
  expiry timestamptz := now() + interval '7 days';
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_admin(target_organization_id) then
    raise exception 'Organization administrator required' using errcode = '42501';
  end if;
  if target_role is null or target_role not in ('manager', 'member', 'viewer') then
    raise exception 'Invalid invitation role' using errcode = '22023';
  end if;
  if normalized_email is null or char_length(normalized_email) not between 3 and 254
     or normalized_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Invalid invitation email' using errcode = '22023';
  end if;
  if target_token_hash is null or target_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid invitation token digest' using errcode = '22023';
  end if;

  select m.status into current_membership_status
  from public.organization_memberships m
  join auth.users u on u.id = m.user_id
  where m.organization_id = target_organization_id
    and lower(u.email) = normalized_email
  limit 1;
  if current_membership_status = 'active' then
    raise exception 'User is already an active organization member' using errcode = '23505';
  elsif current_membership_status = 'suspended' then
    raise exception 'Suspended member must be reactivated by an administrator' using errcode = '23514';
  end if;

  update public.organization_invitations
  set status = 'revoked', revoked_at = now()
  where organization_id = target_organization_id
    and invited_email = normalized_email
    and status = 'pending';

  insert into public.organization_invitations (
    organization_id, invited_email, invited_role, token_hash, invited_by, expires_at
  ) values (
    target_organization_id, normalized_email, target_role, target_token_hash, actor_id, expiry
  ) returning id into new_invitation_id;

  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    target_organization_id, actor_id, 'organization.invitation_created',
    'organization_invitation', new_invitation_id,
    jsonb_build_object('role', target_role, 'expires_at', expiry)
  );

  return query select new_invitation_id, expiry;
end;
$$;

create or replace function public.accept_org_invitation(provided_token_hash text)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  actor_email text := lower(coalesce(auth.jwt() ->> 'email', ''));
  invitation public.organization_invitations%rowtype;
  existing_status text;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if provided_token_hash is null or provided_token_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'Invalid invitation token' using errcode = '22023';
  end if;

  select * into invitation
  from public.organization_invitations i
  where i.token_hash = provided_token_hash
  for update;

  if not found then
    raise exception 'Invitation not found' using errcode = 'P0002';
  end if;
  if invitation.status <> 'pending' then
    raise exception 'Invitation is no longer pending' using errcode = '22023';
  end if;
  if invitation.expires_at <= now() then
    raise exception 'Invitation has expired' using errcode = '22023';
  end if;
  if actor_email = '' or actor_email <> invitation.invited_email then
    raise exception 'Sign in with the invited email address' using errcode = '42501';
  end if;

  select m.status into existing_status
  from public.organization_memberships m
  where m.organization_id = invitation.organization_id and m.user_id = actor_id
  for update;
  if existing_status = 'active' then
    raise exception 'You are already an active member' using errcode = '23505';
  elsif existing_status = 'suspended' then
    raise exception 'A suspended membership cannot be reactivated through an invitation' using errcode = '42501';
  end if;

  insert into public.organization_memberships (
    organization_id, user_id, role, status, invited_by, joined_at
  ) values (
    invitation.organization_id, actor_id, invitation.invited_role, 'active',
    invitation.invited_by, now()
  )
  on conflict (organization_id, user_id) do update
  set role = excluded.role,
      status = 'active',
      invited_by = excluded.invited_by,
      joined_at = now();

  update public.organization_invitations
  set status = 'accepted', accepted_at = now()
  where id = invitation.id;

  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    invitation.organization_id, actor_id, 'organization.invitation_accepted',
    'organization_membership', actor_id,
    jsonb_build_object('role', invitation.invited_role)
  );

  return invitation.organization_id;
end;
$$;

create or replace function public.update_org_member(
  target_organization_id uuid,
  target_user_id uuid,
  next_role text,
  next_status text
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  previous_role text;
  previous_status text;
  event_action text;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.is_org_admin(target_organization_id) then
    raise exception 'Organization administrator required' using errcode = '42501';
  end if;
  if target_user_id = actor_id then
    raise exception 'Administrators cannot change their own membership here' using errcode = '42501';
  end if;
  if next_role is null or next_role not in ('manager', 'member', 'viewer')
     or next_status is null or next_status not in ('active', 'suspended') then
    raise exception 'Invalid membership role or status' using errcode = '22023';
  end if;

  select m.role, m.status into previous_role, previous_status
  from public.organization_memberships m
  where m.organization_id = target_organization_id
    and m.user_id = target_user_id
  for update;

  if not found then
    raise exception 'Organization membership not found' using errcode = 'P0002';
  end if;
  if previous_role in ('owner', 'admin') then
    raise exception 'Owner and administrator roles require a separate governance workflow' using errcode = '42501';
  end if;
  if previous_role = next_role and previous_status = next_status then
    return;
  end if;

  update public.organization_memberships
  set role = next_role, status = next_status
  where organization_id = target_organization_id and user_id = target_user_id;

  if previous_status <> next_status and next_status = 'suspended' then
    event_action := 'organization.member_suspended';
  elsif previous_status <> next_status and next_status = 'active' then
    event_action := 'organization.member_reactivated';
  else
    event_action := 'organization.member_role_changed';
  end if;

  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    target_organization_id, actor_id, event_action,
    'organization_membership', target_user_id,
    jsonb_build_object('previous_role', previous_role, 'role', next_role,
                       'previous_status', previous_status, 'status', next_status)
  );
end;
$$;

create or replace function public.revoke_org_invitation(target_organization_id uuid, target_invitation_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  invitation public.organization_invitations%rowtype;
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  select * into invitation from public.organization_invitations
  where id = target_invitation_id for update;
  if not found or invitation.organization_id <> target_organization_id
     or not public.is_org_admin(target_organization_id) then
    raise exception 'Invitation not found or administrator access required' using errcode = '42501';
  end if;
  if invitation.status <> 'pending' then
    raise exception 'Only pending invitations can be revoked' using errcode = '22023';
  end if;

  update public.organization_invitations
  set status = 'revoked', revoked_at = now()
  where id = target_invitation_id;

  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id)
  values (invitation.organization_id, actor_id, 'organization.invitation_revoked',
          'organization_invitation', target_invitation_id);
end;
$$;

revoke all on function public.create_org_invitation(uuid, text, text, text) from public;
revoke all on function public.accept_org_invitation(text) from public;
revoke all on function public.update_org_member(uuid, uuid, text, text) from public;
revoke all on function public.revoke_org_invitation(uuid, uuid) from public;
grant execute on function public.create_org_invitation(uuid, text, text, text) to authenticated;
grant execute on function public.accept_org_invitation(text) to authenticated;
grant execute on function public.update_org_member(uuid, uuid, text, text) to authenticated;
grant execute on function public.revoke_org_invitation(uuid, uuid) to authenticated;


-- Role-aware write boundary: viewers can read but cannot create or mutate operational data.
create or replace function public.can_edit_org(target_org_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public
as $$
  select exists (
    select 1
    from public.organization_memberships m
    where m.organization_id = target_org_id
      and m.user_id = auth.uid()
      and m.status = 'active'
      and m.role in ('owner', 'admin', 'manager', 'member')
  );
$$;
revoke all on function public.can_edit_org(uuid) from public;
grant execute on function public.can_edit_org(uuid) to authenticated;

-- Documents: viewers retain read access, while active non-viewer roles can upload.
drop policy if exists "documents_insert_active_org_members" on public.documents;
create policy "documents_insert_editable_org_members"
on public.documents for insert to authenticated
with check (created_by = auth.uid() and public.can_edit_org(organization_id));

drop policy if exists "documents_update_creator_or_managers" on public.documents;
create policy "documents_update_editors_or_managers"
on public.documents for update to authenticated
using (
  public.can_edit_org(organization_id)
  and (created_by = auth.uid() or public.can_manage_org(organization_id))
)
with check (
  public.can_edit_org(organization_id)
  and (created_by = auth.uid() or public.can_manage_org(organization_id))
);

drop policy if exists "document_versions_insert_org_members" on public.document_versions;
create policy "document_versions_insert_editable_members"
on public.document_versions for insert to authenticated
with check (
  created_by = auth.uid()
  and public.can_edit_org(organization_id)
  and exists (
    select 1 from public.documents d
    where d.id = document_versions.document_id
      and d.organization_id = document_versions.organization_id
      and d.status = 'active'
  )
  and storage_path = organization_id::text || '/' || document_id::text || '/' || id::text || '/' || split_part(storage_path, '/', 4)
);

drop policy if exists "pactora_document_objects_insert_members" on storage.objects;
create policy "pactora_document_objects_insert_editors"
on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-private-documents'
  and array_length(storage.foldername(name), 1) = 3
  and exists (
    select 1 from public.documents d
    where d.organization_id::text = (storage.foldername(name))[1]
      and d.id::text = (storage.foldername(name))[2]
      and d.status = 'active'
      and public.can_edit_org(d.organization_id)
  )
);

-- Members can add contacts; only managers and administrators can edit existing contacts.
drop policy if exists business_contacts_insert_members on public.business_contacts;
create policy business_contacts_insert_editors on public.business_contacts
for insert to authenticated
with check (public.can_edit_org(organization_id) and created_by = auth.uid());

-- The atomic sales-document RPC is SECURITY DEFINER, so enforce the editor role
-- in a trigger as well as in the direct-insert RLS policy.
drop policy if exists sales_documents_insert_members on public.sales_documents;
create policy sales_documents_insert_editors on public.sales_documents
for insert to authenticated
with check (
  public.can_edit_org(organization_id)
  and created_by = auth.uid()
  and status = 'draft'
);

create or replace function public.guard_sales_document_insert_role()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if not public.can_edit_org(new.organization_id) then
    raise exception 'An editable organization role is required to create sales documents'
      using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_sales_document_insert_role() from public;
create trigger sales_documents_guard_insert_role
before insert on public.sales_documents
for each row execute function public.guard_sales_document_insert_role();

-- Recording money movements is a manager-level operation, not a viewer/member action.
drop policy if exists sales_payments_insert_members on public.sales_payments;
create policy sales_payments_insert_managers on public.sales_payments
for insert to authenticated
with check (
  public.can_manage_org(organization_id)
  and recorded_by = auth.uid()
  and exists (
    select 1 from public.sales_documents d
    where d.id = sales_document_id
      and d.organization_id = sales_payments.organization_id
      and d.document_type = 'invoice'
      and d.status in ('sent', 'accepted', 'partially_paid', 'overdue')
  )
);
