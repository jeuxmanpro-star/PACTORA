-- Final immutable certificate artifact for completed signature envelopes.
create table public.signature_artifacts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  envelope_id uuid not null,
  artifact_type text not null check (artifact_type in ('evidence_certificate')),
  storage_path text not null unique,
  mime_type text not null default 'application/pdf' check (mime_type='application/pdf'),
  byte_size bigint not null check (byte_size between 1 and 52428800),
  checksum_sha256 text not null check (checksum_sha256 ~ '^[a-f0-9]{64}$'),
  source_checksum_sha256 text not null check (source_checksum_sha256 ~ '^[a-f0-9]{64}$'),
  generated_at timestamptz not null default now(),
  generated_by uuid not null references auth.users(id) on delete restrict,
  constraint signature_artifacts_envelope_fk foreign key(envelope_id,organization_id)
    references public.signature_envelopes(id,organization_id) on delete restrict,
  constraint signature_artifacts_path_shape check(storage_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/evidence-certificate-[0-9a-f-]{36}\\.pdf$'),
  unique(envelope_id,artifact_type),
  unique(id,organization_id)
);
create index signature_artifacts_org_recent on public.signature_artifacts(organization_id,generated_at desc);
alter table public.signature_artifacts enable row level security;
grant select on public.signature_artifacts to authenticated;
create policy signature_artifacts_manager_read on public.signature_artifacts
for select to authenticated using(public.can_manage_org(organization_id));

alter table public.signature_events drop constraint if exists signature_events_type;
alter table public.signature_events add constraint signature_events_type
  check(event_type in ('created','sent','viewed','signed','declined','revoked','expired','certificate_generated'));

create or replace function public.reject_signature_artifact_mutation()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin raise exception 'Signature certificate evidence is immutable' using errcode='55000'; end;
$$;
revoke all on function public.reject_signature_artifact_mutation() from public;
create trigger signature_artifacts_immutable before update or delete on public.signature_artifacts
for each row execute function public.reject_signature_artifact_mutation();


-- Artifact persistence and its timeline event commit atomically.
create or replace function public.record_signature_certificate_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into public.signature_events(envelope_id,event_type,actor_user_id,metadata)
  values(new.envelope_id,'certificate_generated',new.generated_by,jsonb_build_object(
    'artifact_id',new.id,
    'checksum_sha256',new.checksum_sha256,
    'source_checksum_sha256',new.source_checksum_sha256
  ));
  return new;
end;
$$;
revoke all on function public.record_signature_certificate_event() from public;
create trigger signature_artifact_certificate_event
after insert on public.signature_artifacts
for each row execute function public.record_signature_certificate_event();
),
  unique(envelope_id,artifact_type),
  unique(id,organization_id)
);
create index signature_artifacts_org_recent on public.signature_artifacts(organization_id,generated_at desc);
alter table public.signature_artifacts enable row level security;
grant select on public.signature_artifacts to authenticated;
create policy signature_artifacts_manager_read on public.signature_artifacts
for select to authenticated using(public.can_manage_org(organization_id));

alter table public.signature_events drop constraint if exists signature_events_type;
alter table public.signature_events add constraint signature_events_type
  check(event_type in ('created','sent','viewed','signed','declined','revoked','expired','certificate_generated'));

create or replace function public.reject_signature_artifact_mutation()
returns trigger language plpgsql set search_path=pg_catalog as $$
begin raise exception 'Signature certificate evidence is immutable' using errcode='55000'; end;
$$;
revoke all on function public.reject_signature_artifact_mutation() from public;
create trigger signature_artifacts_immutable before update or delete on public.signature_artifacts
for each row execute function public.reject_signature_artifact_mutation();


-- Artifact persistence and its timeline event commit atomically.
create or replace function public.record_signature_certificate_event()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  insert into public.signature_events(envelope_id,event_type,actor_user_id,metadata)
  values(new.envelope_id,'certificate_generated',new.generated_by,jsonb_build_object(
    'artifact_id',new.id,
    'checksum_sha256',new.checksum_sha256,
    'source_checksum_sha256',new.source_checksum_sha256
  ));
  return new;
end;
$$;
revoke all on function public.record_signature_certificate_event() from public;
create trigger signature_artifact_certificate_event
after insert on public.signature_artifacts
for each row execute function public.record_signature_certificate_event();
