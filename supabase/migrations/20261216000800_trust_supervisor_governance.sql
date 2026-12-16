-- Explicit platform supervisor grants and controlled evidence reassignment.
create table public.platform_verification_supervisors (
 user_id uuid primary key references public.platform_verification_reviewers(user_id) on delete restrict,
 active boolean not null default true,
 granted_by uuid references auth.users(id) on delete restrict,
 granted_at timestamptz not null default now(),
 revoked_at timestamptz,
 check((active and revoked_at is null) or (not active and revoked_at is not null))
);
alter table public.platform_verification_supervisors enable row level security;
revoke all on public.platform_verification_supervisors from public,anon,authenticated;
grant select,insert,update,delete on public.platform_verification_supervisors to service_role;

do $block$
declare existing_check record;
begin
 for existing_check in
  select conname from pg_constraint
  where conrelid='public.organization_verification_review_assignment_events'::regclass
   and contype='c' and pg_get_constraintdef(oid) ilike '%event_type%'
 loop
  execute format('alter table public.organization_verification_review_assignment_events drop constraint %I',existing_check.conname);
 end loop;
end;
$block$;
alter table public.organization_verification_review_assignment_events
 add constraint organization_verification_review_assignment_events_event_type_check
 check(event_type in ('claimed','released','completed','reassigned'));

create or replace function public.reassign_organization_verification_document(
 target_document_id uuid,target_supervisor_user_id uuid,target_reviewer_user_id uuid,target_reason text
) returns table(old_assignment_id uuid,new_assignment_id uuid,new_due_at timestamptz)
language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare doc public.organization_verification_documents%rowtype;
 old_assignment public.organization_verification_review_assignments%rowtype;
 target_reviewer public.platform_verification_reviewers%rowtype;
 created_id uuid; deadline timestamptz:=now()+interval '48 hours';
 clean_reason text:=btrim(coalesce(target_reason,''));
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted supervisor workflow required' using errcode='42501';
 end if;
 if length(clean_reason)<12 or length(clean_reason)>800 then
  raise exception 'A meaningful reassignment reason is required' using errcode='22023';
 end if;
 if not exists(select 1 from public.platform_verification_supervisors
  where user_id=target_supervisor_user_id and active=true) then
  raise exception 'Active platform supervisor required' using errcode='42501';
 end if;
 select * into target_reviewer from public.platform_verification_reviewers
  where user_id=target_reviewer_user_id and active=true for share;
 if not found then raise exception 'Target reviewer is not active' using errcode='42501'; end if;
 select * into doc from public.organization_verification_documents
  where id=target_document_id for update;
 if not found then raise exception 'Evidence document not found' using errcode='P0002'; end if;
 if doc.status not in ('uploaded','under_review','replacement_requested') then
  raise exception 'Only actionable evidence can be reassigned' using errcode='55000';
 end if;
 select * into old_assignment from public.organization_verification_review_assignments
  where document_id=doc.id and status='active' for update;
 if not found then raise exception 'An active assignment is required' using errcode='55000'; end if;
 if old_assignment.reviewer_user_id=target_reviewer_user_id then
  raise exception 'Choose a different reviewer' using errcode='22023';
 end if;
 update public.organization_verification_review_assignments
  set status='released',released_at=now() where id=old_assignment.id;
 insert into public.organization_verification_review_assignment_events
  (organization_id,assignment_id,document_id,actor_user_id,event_type,metadata)
 values(doc.organization_id,old_assignment.id,doc.id,target_supervisor_user_id,'reassigned',
  jsonb_build_object('direction','from','reason',clean_reason,'target_reviewer_user_id',target_reviewer_user_id));
 insert into public.organization_verification_review_assignments
  (organization_id,document_id,reviewer_user_id,due_at)
 values(doc.organization_id,doc.id,target_reviewer_user_id,deadline) returning id into created_id;
 insert into public.organization_verification_review_assignment_events
  (organization_id,assignment_id,document_id,actor_user_id,event_type,metadata)
 values(doc.organization_id,created_id,doc.id,target_supervisor_user_id,'reassigned',
  jsonb_build_object('direction','to','reason',clean_reason,'previous_reviewer_user_id',old_assignment.reviewer_user_id,'due_at',deadline));
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(doc.organization_id,target_supervisor_user_id,'organization.verification.review_reassigned',
  'organization_verification_document',doc.id,jsonb_build_object('previous_assignment_id',old_assignment.id,
   'new_assignment_id',created_id,'previous_reviewer_user_id',old_assignment.reviewer_user_id,
   'new_reviewer_user_id',target_reviewer_user_id,'reason',clean_reason,'due_at',deadline));
 return query select old_assignment.id,created_id,deadline;
end;
$fn$;
revoke all on function public.reassign_organization_verification_document(uuid,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.reassign_organization_verification_document(uuid,uuid,uuid,text) to service_role;
