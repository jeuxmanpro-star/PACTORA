create table public.platform_verification_reviewers (
 user_id uuid primary key references auth.users(id) on delete restrict,
 display_name text not null check(char_length(trim(display_name)) between 2 and 120),
 active boolean not null default true,
 granted_by uuid references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),updated_at timestamptz not null default now()
);
alter table public.platform_verification_reviewers enable row level security;
revoke all on public.platform_verification_reviewers from public,anon,authenticated;
grant select,insert,update,delete on public.platform_verification_reviewers to service_role;

create table public.organization_verification_evidence_vaults (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 document_id uuid not null,document_version_id uuid not null,
 snapshot_payload jsonb not null check(jsonb_typeof(snapshot_payload)='object'),
 snapshot_canonical_json text not null,
 snapshot_sha256 text not null check(snapshot_sha256 ~ '^[a-f0-9]{64}$'),
 reviewer_user_id uuid not null references public.platform_verification_reviewers(user_id) on delete restrict,
 created_at timestamptz not null default now(),
 foreign key(document_id,organization_id) references public.organization_verification_documents(id,organization_id) on delete restrict,
 foreign key(document_version_id,document_id,organization_id)
  references public.organization_verification_document_versions(id,document_id,organization_id) on delete restrict,
 unique(document_version_id)
);
create index organization_verification_evidence_vault_org_idx on public.organization_verification_evidence_vaults(organization_id,created_at desc);
alter table public.organization_verification_evidence_vaults enable row level security;
revoke all on public.organization_verification_evidence_vaults from public,anon,authenticated;
grant select on public.organization_verification_evidence_vaults to authenticated;
grant all on public.organization_verification_evidence_vaults to service_role;
create policy organization_verification_evidence_vault_admin_read on public.organization_verification_evidence_vaults
 for select to authenticated using(public.is_org_admin(organization_id));
create or replace function public.prevent_institutional_evidence_vault_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Institutional evidence vault snapshots are immutable' using errcode='55000'; end;
$$;
create trigger institutional_evidence_vault_immutable before update or delete on public.organization_verification_evidence_vaults
for each row execute function public.prevent_institutional_evidence_vault_mutation();

drop function if exists public.review_organization_verification_document(uuid,uuid,text,text,text,date);
create or replace function public.review_organization_verification_document(
 target_document_id uuid,target_version_id uuid,target_decision text,target_reason_code text,
 target_request_message text,target_expires_at date,target_reviewer_user_id uuid
) returns table(decision text,vault_id uuid,vault_sha256 text)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare
 actor_role text:=coalesce(current_setting('request.jwt.claim.role',true),'');
 reviewer public.platform_verification_reviewers%rowtype;
 doc public.organization_verification_documents%rowtype;
 version_row public.organization_verification_document_versions%rowtype;
 profile_row public.organization_verification_profiles%rowtype;
 event_name text;payload jsonb;canonical text;digest_value text;new_vault_id uuid;provider_digest text;
begin
 if actor_role<>'service_role' then raise exception 'Trusted platform reviewer required' using errcode='42501'; end if;
 select * into reviewer from public.platform_verification_reviewers where user_id=target_reviewer_user_id and active=true;
 if not found then raise exception 'Active platform reviewer required' using errcode='42501'; end if;
 if target_decision is null or target_decision not in ('under_review','accepted','rejected','replacement_requested','expired')
  or char_length(coalesce(target_reason_code,''))>80 or char_length(coalesce(target_request_message,''))>1200
  or (target_decision in ('rejected','replacement_requested') and char_length(trim(coalesce(target_request_message,'')))<8) then
  raise exception 'Invalid evidence decision or missing explanation' using errcode='22023';
 end if;
 select * into doc from public.organization_verification_documents where id=target_document_id for update;
 if not found then raise exception 'Evidence document not found' using errcode='P0002'; end if;
 select * into version_row from public.organization_verification_document_versions
  where id=target_version_id and document_id=doc.id and organization_id=doc.organization_id;
 if not found or doc.latest_version_id is distinct from target_version_id then
  raise exception 'Review must target the current document version' using errcode='23514';
 end if;
 if target_decision='under_review' and doc.status not in ('uploaded','replacement_requested') then
  raise exception 'Only a new or replacement upload can enter review' using errcode='55000';
 end if;
 if target_decision in ('accepted','rejected','replacement_requested') and doc.status<>'under_review' then
  raise exception 'Start review before recording a decision' using errcode='55000';
 end if;
 if target_decision='expired' and (doc.status<>'accepted' or (doc.expires_at is not null and doc.expires_at>current_date)) then
  raise exception 'Only accepted evidence whose expiry has arrived can be expired' using errcode='55000';
 end if;
 if target_decision='accepted' and target_expires_at is not null and target_expires_at<current_date then
  raise exception 'Accepted evidence cannot already be expired' using errcode='22023';
 end if;
 update public.organization_verification_documents set status=target_decision,
  expires_at=case when target_decision='accepted' then target_expires_at else expires_at end,updated_at=now()
  where id=doc.id;
 event_name:=case when target_decision='under_review' then 'review_started'
  when target_decision='accepted' then 'accepted' when target_decision='rejected' then 'rejected'
  when target_decision='replacement_requested' and nullif(trim(target_request_message),'') is not null then 'information_requested'
  when target_decision='replacement_requested' then 'replacement_requested' else 'expired' end;
 insert into public.organization_verification_document_events(organization_id,document_id,version_id,event_type,actor_user_id,metadata)
 values(doc.organization_id,doc.id,version_row.id,event_name,target_reviewer_user_id,
  jsonb_build_object('reason_code',nullif(target_reason_code,''),'message',nullif(target_request_message,''),
   'expires_at',case when target_decision='accepted' then target_expires_at else null end,
   'reviewed_version',version_row.version_number,'reviewer_name',reviewer.display_name));
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(doc.organization_id,target_reviewer_user_id,'organization.verification.evidence_reviewed',
  'organization_verification_document',doc.id,
  jsonb_build_object('decision',target_decision,'version_id',version_row.id,'reason_code',target_reason_code,'reviewer_name',reviewer.display_name));
 if target_decision='accepted' then
  select * into profile_row from public.organization_verification_profiles where organization_id=doc.organization_id;
  if not found then raise exception 'Institutional profile is required before evidence acceptance' using errcode='23514'; end if;
  select e.evidence_sha256 into provider_digest from public.organization_verification_provider_events e
   where e.organization_id=doc.organization_id order by e.received_at desc limit 1;
  payload:=jsonb_build_object(
   'schema','pactora.institutional-evidence-vault','schemaVersion',1,'organizationId',doc.organization_id,
   'institutionalProfile',jsonb_build_object('legalName',profile_row.legal_name,'entityType',profile_row.entity_type,
    'registrationCountry',profile_row.registration_country,'registrationNumber',profile_row.registration_number,
    'taxIdentifier',profile_row.tax_identifier),
   'document',jsonb_build_object('id',doc.id,'category',doc.category,'title',doc.title,'status','accepted',
    'versionId',version_row.id,'versionNumber',version_row.version_number,'filename',version_row.original_filename,
    'mimeType',version_row.mime_type,'byteSize',version_row.byte_size,'fileSha256',version_row.checksum_sha256,'expiresAt',target_expires_at),
   'review',jsonb_build_object('reviewerUserId',target_reviewer_user_id,'reviewerName',reviewer.display_name,
    'decision','accepted','reasonCode',nullif(target_reason_code,''),'reviewedAt',now()),
   'providerAttestationSha256',provider_digest,
   'integrity',jsonb_build_object('algorithm','SHA-256',
    'scope','Canonical JSON snapshot of the accepted institutional evidence version and review record.',
    'limitation','A digest proves integrity of the stored snapshot bytes, not issuer authenticity or legal validity.')
  );
  canonical:=payload::text;
  digest_value:=encode(public.digest(convert_to(canonical,'UTF8'),'sha256'),'hex');
  insert into public.organization_verification_evidence_vaults(organization_id,document_id,document_version_id,
   snapshot_payload,snapshot_canonical_json,snapshot_sha256,reviewer_user_id)
  values(doc.organization_id,doc.id,version_row.id,payload,canonical,digest_value,target_reviewer_user_id)
  returning id into new_vault_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(doc.organization_id,target_reviewer_user_id,'organization.verification.evidence_vault_sealed',
   'organization_verification_evidence_vault',new_vault_id,
   jsonb_build_object('document_id',doc.id,'version_id',version_row.id,'snapshot_sha256',digest_value));
 end if;
 return query select target_decision,new_vault_id,digest_value;
end;
$$;
revoke all on function public.review_organization_verification_document(uuid,uuid,text,text,text,date,uuid) from public,anon,authenticated;
grant execute on function public.review_organization_verification_document(uuid,uuid,text,text,text,date,uuid) to service_role;
