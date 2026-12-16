-- Controlled reviewer self-claim workflow with immutable assignment history.
create table public.organization_verification_review_assignments (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 document_id uuid not null,
 reviewer_user_id uuid not null references public.platform_verification_reviewers(user_id) on delete restrict,
 status text not null default 'active' check(status in ('active','released','completed')),
 assigned_at timestamptz not null default now(),
 due_at timestamptz not null default (now()+interval '48 hours'),
 released_at timestamptz,
 completed_at timestamptz,
 created_at timestamptz not null default now(),
 foreign key(document_id,organization_id)
  references public.organization_verification_documents(id,organization_id) on delete restrict,
 check((status='active' and released_at is null and completed_at is null)
  or (status='released' and released_at is not null and completed_at is null)
  or (status='completed' and completed_at is not null and released_at is null))
);
create unique index organization_verification_one_active_assignment
 on public.organization_verification_review_assignments(document_id) where status='active';
create index organization_verification_assignments_reviewer_idx
 on public.organization_verification_review_assignments(reviewer_user_id,status,due_at);
create index organization_verification_assignments_org_idx
 on public.organization_verification_review_assignments(organization_id,assigned_at desc);
alter table public.organization_verification_review_assignments enable row level security;
revoke all on public.organization_verification_review_assignments from public,anon,authenticated;
grant all on public.organization_verification_review_assignments to service_role;

create table public.organization_verification_review_assignment_events (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 assignment_id uuid not null references public.organization_verification_review_assignments(id) on delete restrict,
 document_id uuid not null,
 actor_user_id uuid not null references public.platform_verification_reviewers(user_id) on delete restrict,
 event_type text not null check(event_type in ('claimed','released','completed')),
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now(),
 foreign key(document_id,organization_id)
  references public.organization_verification_documents(id,organization_id) on delete restrict
);
create index organization_verification_assignment_events_document_idx
 on public.organization_verification_review_assignment_events(document_id,created_at desc);
create index organization_verification_assignment_events_org_idx
 on public.organization_verification_review_assignment_events(organization_id,created_at desc);
alter table public.organization_verification_review_assignment_events enable row level security;
revoke all on public.organization_verification_review_assignment_events from public,anon,authenticated;
grant select,insert on public.organization_verification_review_assignment_events to service_role;

create or replace function public.prevent_review_assignment_event_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Reviewer assignment events are append-only' using errcode='55000'; end;
$$;
create trigger organization_verification_assignment_events_immutable
 before update or delete on public.organization_verification_review_assignment_events
 for each row execute function public.prevent_review_assignment_event_mutation();

create or replace function public.claim_organization_verification_document(
 target_document_id uuid,target_reviewer_user_id uuid
) returns table(assignment_id uuid,assigned_to uuid,due_at timestamptz,was_already_claimed boolean)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare doc public.organization_verification_documents%rowtype;
 reviewer public.platform_verification_reviewers%rowtype;
 active_row public.organization_verification_review_assignments%rowtype;
 new_id uuid; deadline timestamptz:=now()+interval '48 hours';
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted platform reviewer workflow required' using errcode='42501';
 end if;
 select * into reviewer from public.platform_verification_reviewers
  where user_id=target_reviewer_user_id and active=true;
 if not found then raise exception 'Active platform reviewer required' using errcode='42501'; end if;
 select * into doc from public.organization_verification_documents where id=target_document_id for update;
 if not found then raise exception 'Evidence document not found' using errcode='P0002'; end if;
 if doc.status not in ('uploaded','under_review','replacement_requested') then
  raise exception 'Only actionable evidence can be claimed' using errcode='55000';
 end if;
 select * into active_row from public.organization_verification_review_assignments
  where document_id=doc.id and status='active' for update;
 if found then
  if active_row.reviewer_user_id<>target_reviewer_user_id then
   raise exception 'Evidence is already assigned to another reviewer' using errcode='23505';
  end if;
  return query select active_row.id,active_row.reviewer_user_id,active_row.due_at,true;
  return;
 end if;
 insert into public.organization_verification_review_assignments(organization_id,document_id,reviewer_user_id,due_at)
 values(doc.organization_id,doc.id,target_reviewer_user_id,deadline) returning id into new_id;
 insert into public.organization_verification_review_assignment_events(organization_id,assignment_id,document_id,actor_user_id,event_type,metadata)
 values(doc.organization_id,new_id,doc.id,target_reviewer_user_id,'claimed',
  jsonb_build_object('due_at',deadline,'sla_hours',48));
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(doc.organization_id,target_reviewer_user_id,'organization.verification.review_claimed',
  'organization_verification_document',doc.id,jsonb_build_object('assignment_id',new_id,'due_at',deadline));
 return query select new_id,target_reviewer_user_id,deadline,false;
end;
$$;
revoke all on function public.claim_organization_verification_document(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_organization_verification_document(uuid,uuid) to service_role;

create or replace function public.release_organization_verification_document(
 target_document_id uuid,target_reviewer_user_id uuid
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare doc public.organization_verification_documents%rowtype;
 active_row public.organization_verification_review_assignments%rowtype;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted platform reviewer workflow required' using errcode='42501';
 end if;
 if not exists(select 1 from public.platform_verification_reviewers where user_id=target_reviewer_user_id and active=true) then
  raise exception 'Active platform reviewer required' using errcode='42501';
 end if;
 select * into doc from public.organization_verification_documents where id=target_document_id for update;
 if not found then raise exception 'Evidence document not found' using errcode='P0002'; end if;
 select * into active_row from public.organization_verification_review_assignments
  where document_id=doc.id and status='active' for update;
 if not found or active_row.reviewer_user_id<>target_reviewer_user_id then
  raise exception 'Only the assigned reviewer can release this dossier' using errcode='42501';
 end if;
 update public.organization_verification_review_assignments
  set status='released',released_at=now() where id=active_row.id;
 insert into public.organization_verification_review_assignment_events(organization_id,assignment_id,document_id,actor_user_id,event_type)
 values(doc.organization_id,active_row.id,doc.id,target_reviewer_user_id,'released');
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(doc.organization_id,target_reviewer_user_id,'organization.verification.review_released',
  'organization_verification_document',doc.id,jsonb_build_object('assignment_id',active_row.id));
 return active_row.id;
end;
$$;
revoke all on function public.release_organization_verification_document(uuid,uuid) from public,anon,authenticated;
grant execute on function public.release_organization_verification_document(uuid,uuid) to service_role;

create or replace function public.complete_organization_verification_assignment_after_decision()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare active_row public.organization_verification_review_assignments%rowtype;
begin
 if new.status in ('accepted','rejected','replacement_requested','expired')
  and old.status is distinct from new.status then
  select * into active_row from public.organization_verification_review_assignments
   where document_id=new.id and status='active' for update;
  if found then
   update public.organization_verification_review_assignments
    set status='completed',completed_at=now() where id=active_row.id;
   insert into public.organization_verification_review_assignment_events(organization_id,assignment_id,document_id,actor_user_id,event_type,metadata)
   values(new.organization_id,active_row.id,new.id,active_row.reviewer_user_id,'completed',
    jsonb_build_object('document_status',new.status));
   insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
   values(new.organization_id,active_row.reviewer_user_id,'organization.verification.review_assignment_completed',
    'organization_verification_document',new.id,jsonb_build_object('assignment_id',active_row.id,'document_status',new.status));
  end if;
 end if;
 return new;
end;
$$;
revoke all on function public.complete_organization_verification_assignment_after_decision() from public,anon,authenticated;
create trigger organization_verification_assignment_complete_after_decision
 after update of status on public.organization_verification_documents
 for each row execute function public.complete_organization_verification_assignment_after_decision();
