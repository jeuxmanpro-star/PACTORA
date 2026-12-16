-- Institutional evidence center: private, versioned legal evidence with platform-only review.
create table public.organization_verification_documents (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  category text not null check (category in ('registration_certificate','tax_registration','proof_of_address','director_identity','beneficial_ownership','board_mandate','operating_license','other')),
  title text not null check (char_length(trim(title)) between 2 and 180),
  status text not null default 'uploaded' check (status in ('uploaded','under_review','accepted','rejected','replacement_requested','expired')),
  latest_version_id uuid,
  latest_version_number integer not null default 0 check (latest_version_number >= 0),
  expires_at date,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (id, organization_id)
);
create index organization_verification_documents_org_idx on public.organization_verification_documents(organization_id, created_at desc);

create table public.organization_verification_document_versions (
  id uuid primary key,
  document_id uuid not null,
  organization_id uuid not null,
  version_number integer not null check (version_number > 0),
  storage_path text not null unique,
  original_filename text not null check (char_length(original_filename) between 1 and 180),
  mime_type text not null check (mime_type in ('application/pdf','image/jpeg','image/png','image/webp')),
  byte_size bigint not null check (byte_size between 1 and 15728640),
  checksum_sha256 text not null check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  uploaded_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.organization_verification_documents(id, organization_id) on delete restrict,
  unique (document_id, version_number),
  unique (id, document_id, organization_id),
  check (storage_path = organization_id::text || '/' || document_id::text || '/' || id::text || '/evidence')
);
alter table public.organization_verification_documents add constraint organization_verification_documents_latest_version_fk
  foreign key (latest_version_id, id, organization_id)
  references public.organization_verification_document_versions(id, document_id, organization_id)
  deferrable initially deferred;

create table public.organization_verification_document_events (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  document_id uuid not null,
  version_id uuid,
  event_type text not null check (event_type in ('uploaded','replacement_uploaded','review_started','accepted','rejected','replacement_requested','expired','information_requested')),
  actor_user_id uuid,
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  foreign key (document_id, organization_id) references public.organization_verification_documents(id, organization_id) on delete restrict,
  foreign key (version_id, document_id, organization_id) references public.organization_verification_document_versions(id, document_id, organization_id) on delete restrict
);
create index organization_verification_document_events_idx on public.organization_verification_document_events(organization_id, document_id, created_at desc);

alter table public.organization_verification_documents enable row level security;
alter table public.organization_verification_document_versions enable row level security;
alter table public.organization_verification_document_events enable row level security;
revoke all on public.organization_verification_documents from anon, public;
revoke all on public.organization_verification_document_versions from anon, public;
revoke all on public.organization_verification_document_events from anon, public;
grant select, insert on public.organization_verification_documents to authenticated;
grant select, insert on public.organization_verification_document_versions to authenticated;
grant select on public.organization_verification_document_events to authenticated;

create policy institutional_evidence_documents_admin_read on public.organization_verification_documents for select to authenticated
using (public.is_org_admin(organization_id));
-- A tenant can create only an unreviewed shell. Review fields cannot be forged on insert.
create policy institutional_evidence_documents_admin_insert on public.organization_verification_documents for insert to authenticated
with check (created_by = auth.uid() and public.is_org_admin(organization_id)
  and status = 'uploaded' and latest_version_id is null and latest_version_number = 0 and expires_at is null);
create policy institutional_evidence_versions_admin_read on public.organization_verification_document_versions for select to authenticated
using (public.is_org_admin(organization_id));
create policy institutional_evidence_versions_admin_insert on public.organization_verification_document_versions for insert to authenticated
with check (uploaded_by = auth.uid() and public.is_org_admin(organization_id)
  and exists (select 1 from public.organization_verification_documents d
    where d.id = organization_verification_document_versions.document_id
      and d.organization_id = organization_verification_document_versions.organization_id));
create policy institutional_evidence_events_admin_read on public.organization_verification_document_events for select to authenticated
using (public.is_org_admin(organization_id));

create or replace function public.prevent_institutional_evidence_version_mutation()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin raise exception 'Institutional evidence versions are immutable' using errcode = '55000'; end;
$$;
create trigger institutional_evidence_versions_immutable before update or delete on public.organization_verification_document_versions
for each row execute function public.prevent_institutional_evidence_version_mutation();

create or replace function public.prevent_institutional_evidence_event_mutation()
returns trigger language plpgsql set search_path = pg_catalog, public as $$
begin raise exception 'Institutional evidence events are append-only' using errcode = '55000'; end;
$$;
create trigger institutional_evidence_events_immutable before update or delete on public.organization_verification_document_events
for each row execute function public.prevent_institutional_evidence_event_mutation();

create or replace function public.audit_institutional_evidence_version()
returns trigger language plpgsql security definer set search_path = pg_catalog, public as $$
declare prior_version integer;
begin
  select latest_version_number into prior_version from public.organization_verification_documents
  where id = new.document_id and organization_id = new.organization_id for update;
  if not found or new.version_number <> prior_version + 1 then
    raise exception 'Evidence version sequence conflict' using errcode = '23514';
  end if;
  update public.organization_verification_documents set latest_version_id = new.id,
    latest_version_number = new.version_number,
    status = case when new.version_number = 1 then 'uploaded' else 'replacement_requested' end,
    updated_at = now()
  where id = new.document_id and organization_id = new.organization_id;
  insert into public.organization_verification_document_events(organization_id,document_id,version_id,event_type,actor_user_id,metadata)
  values (new.organization_id,new.document_id,new.id,
    case when new.version_number = 1 then 'uploaded' else 'replacement_uploaded' end,
    auth.uid(),jsonb_build_object('version_number',new.version_number,'mime_type',new.mime_type,
      'byte_size',new.byte_size,'sha256',new.checksum_sha256));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values (new.organization_id,auth.uid(),'organization.verification.evidence_uploaded',
    'organization_verification_document',new.document_id,
    jsonb_build_object('version_id',new.id,'version_number',new.version_number,'sha256',new.checksum_sha256));
  return new;
end;
$$;
create trigger institutional_evidence_version_register after insert on public.organization_verification_document_versions
for each row execute function public.audit_institutional_evidence_version();

-- Only a trusted platform service can review evidence. Organization admins cannot self-approve.
create or replace function public.review_organization_verification_document(
  target_document_id uuid,target_version_id uuid,target_decision text,
  target_reason_code text,target_request_message text,target_expires_at date
)
returns text language plpgsql security definer set search_path = pg_catalog, public as $$
declare
  actor_role text := coalesce(current_setting('request.jwt.claim.role', true), '');
  doc public.organization_verification_documents%rowtype;
  version_row public.organization_verification_document_versions%rowtype;
  next_event text;
begin
  if actor_role <> 'service_role' then raise exception 'Trusted platform reviewer required' using errcode = '42501'; end if;
  if target_decision is null or target_decision not in ('under_review','accepted','rejected','replacement_requested','expired')
     or char_length(coalesce(target_reason_code,'')) > 80 or char_length(coalesce(target_request_message,'')) > 1200 then
    raise exception 'Invalid evidence decision' using errcode = '22023';
  end if;
  select * into doc from public.organization_verification_documents where id = target_document_id for update;
  if not found then raise exception 'Evidence document not found' using errcode = 'P0002'; end if;
  select * into version_row from public.organization_verification_document_versions
  where id = target_version_id and document_id = doc.id and organization_id = doc.organization_id;
  if not found or doc.latest_version_id is distinct from target_version_id then
    raise exception 'Review must target the current document version' using errcode = '23514';
  end if;
  if target_decision = 'accepted' and target_expires_at is not null and target_expires_at < current_date then
    raise exception 'Accepted evidence cannot already be expired' using errcode = '22023';
  end if;
  update public.organization_verification_documents set status = target_decision,
    expires_at = coalesce(target_expires_at,expires_at),updated_at = now() where id = doc.id;
  next_event := case target_decision when 'under_review' then 'review_started'
    when 'accepted' then 'accepted' when 'rejected' then 'rejected'
    when 'replacement_requested' then 'replacement_requested' else 'expired' end;
  insert into public.organization_verification_document_events(organization_id,document_id,version_id,event_type,actor_user_id,metadata)
  values (doc.organization_id,doc.id,version_row.id,next_event,null,
    jsonb_build_object('reason_code',nullif(target_reason_code,''),'message',nullif(target_request_message,''),
      'expires_at',target_expires_at,'reviewed_version',version_row.version_number));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values (doc.organization_id,null,'organization.verification.evidence_reviewed',
    'organization_verification_document',doc.id,
    jsonb_build_object('decision',target_decision,'version_id',version_row.id,'reason_code',target_reason_code));
  return target_decision;
end;
$$;
revoke all on function public.review_organization_verification_document(uuid,uuid,text,text,text,date) from public, anon, authenticated;
grant execute on function public.review_organization_verification_document(uuid,uuid,text,text,text,date) to service_role;

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('pactora-institutional-evidence','pactora-institutional-evidence',false,15728640,
  array['application/pdf','image/jpeg','image/png','image/webp'])
on conflict (id) do update set public=false,file_size_limit=excluded.file_size_limit,allowed_mime_types=excluded.allowed_mime_types;

create policy institutional_evidence_storage_insert_admin on storage.objects for insert to authenticated
with check (
  bucket_id = 'pactora-institutional-evidence' and array_length(storage.foldername(name),1) = 3
  and (storage.foldername(name))[3] = split_part(name,'/',3)
  and exists (select 1 from public.organization_verification_profiles p
    where p.organization_id::text = (storage.foldername(name))[1]
      and public.is_org_admin(p.organization_id))
);
create policy institutional_evidence_storage_read_registered_admin on storage.objects for select to authenticated
using (
  bucket_id = 'pactora-institutional-evidence'
  and exists (select 1 from public.organization_verification_document_versions v
    where v.storage_path = storage.objects.name
      and v.organization_id::text = (storage.foldername(storage.objects.name))[1]
      and v.document_id::text = (storage.foldername(storage.objects.name))[2]
      and public.is_org_admin(v.organization_id))
);
-- No client UPDATE/DELETE policy: replacing evidence creates a new immutable version.
