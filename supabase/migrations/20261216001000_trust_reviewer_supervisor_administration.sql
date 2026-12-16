-- Controlled platform reviewer and supervisor lifecycle.
create table public.platform_verification_governance_events (
 id uuid primary key default gen_random_uuid(),
 actor_user_id uuid not null references auth.users(id) on delete restrict,
 target_user_id uuid not null references auth.users(id) on delete restrict,
 event_type text not null check(event_type in ('reviewer_activated','reviewer_updated','reviewer_deactivated','supervisor_granted','supervisor_revoked')),
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now()
);
create index platform_verification_governance_events_created_idx on public.platform_verification_governance_events(created_at desc,id desc);
create index platform_verification_governance_events_target_idx on public.platform_verification_governance_events(target_user_id,created_at desc);
alter table public.platform_verification_governance_events enable row level security;
revoke all on public.platform_verification_governance_events from public,anon,authenticated;
grant select,insert on public.platform_verification_governance_events to service_role;
create or replace function public.prevent_platform_verification_governance_event_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Platform governance events are append-only' using errcode='55000'; end;
$$;
create trigger platform_verification_governance_events_immutable
 before update or delete on public.platform_verification_governance_events
 for each row execute function public.prevent_platform_verification_governance_event_mutation();

create or replace function public.manage_platform_verification_reviewer(
 target_actor_user_id uuid,target_user_id uuid,target_display_name text,target_active boolean
) returns void language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare old_row public.platform_verification_reviewers%rowtype; clean_name text:=btrim(coalesce(target_display_name,''));
begin
 perform pg_advisory_xact_lock(hashtextextended('pactora-platform-supervisor-governance',0));
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted supervisor workflow required' using errcode='42501';
 end if;
 if target_actor_user_id=target_user_id then raise exception 'Self-management is not allowed' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_actor_user_id and active=true) then
  raise exception 'Active platform supervisor required' using errcode='42501';
 end if;
 if not exists(select 1 from auth.users where id=target_user_id) then
  raise exception 'Target account does not exist' using errcode='P0002';
 end if;
 select * into old_row from public.platform_verification_reviewers where user_id=target_user_id for update;
 if target_active then
  if length(clean_name)<2 or length(clean_name)>120 then raise exception 'Display name must contain 2 to 120 characters' using errcode='22023'; end if;
  insert into public.platform_verification_reviewers(user_id,display_name,active,granted_by)
   values(target_user_id,clean_name,true,target_actor_user_id)
   on conflict(user_id) do update set display_name=excluded.display_name,active=true,granted_by=target_actor_user_id,updated_at=now();
  insert into public.platform_verification_governance_events(actor_user_id,target_user_id,event_type,metadata)
   values(target_actor_user_id,target_user_id,case when old_row.user_id is null or old_row.active=false then 'reviewer_activated' else 'reviewer_updated' end,
    jsonb_build_object('display_name',clean_name,'previous_active',coalesce(old_row.active,false),'active',true));
 else
  if old_row.user_id is null then raise exception 'Reviewer account not found' using errcode='P0002'; end if;
  if exists(select 1 from public.platform_verification_supervisors where user_id=target_user_id and active=true) then
   raise exception 'Revoke supervisor access before deactivating reviewer access' using errcode='55000';
  end if;
  if exists(select 1 from public.organization_verification_review_assignments where reviewer_user_id=target_user_id and status='active') then
   raise exception 'Release or reassign active dossiers before deactivation' using errcode='55000';
  end if;
  update public.platform_verification_reviewers set active=false,updated_at=now() where user_id=target_user_id and active=true;
  if old_row.active then
   insert into public.platform_verification_governance_events(actor_user_id,target_user_id,event_type,metadata)
    values(target_actor_user_id,target_user_id,'reviewer_deactivated',jsonb_build_object('display_name',old_row.display_name,'active',false));
  end if;
 end if;
end;
$fn$;
revoke all on function public.manage_platform_verification_reviewer(uuid,uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.manage_platform_verification_reviewer(uuid,uuid,text,boolean) to service_role;

create or replace function public.manage_platform_verification_supervisor(
 target_actor_user_id uuid,target_user_id uuid,target_active boolean
) returns void language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare current_supervisor public.platform_verification_supervisors%rowtype;
begin
 perform pg_advisory_xact_lock(hashtextextended('pactora-platform-supervisor-governance',0));
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted supervisor workflow required' using errcode='42501';
 end if;
 if target_actor_user_id=target_user_id then raise exception 'Self-management is not allowed' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_actor_user_id and active=true) then
  raise exception 'Active platform supervisor required' using errcode='42501';
 end if;
 select * into current_supervisor from public.platform_verification_supervisors where user_id=target_user_id for update;
 if target_active then
  perform 1 from public.platform_verification_reviewers where user_id=target_user_id and active=true for share;
  if not found then raise exception 'An active reviewer account is required before supervisor promotion' using errcode='55000'; end if;
  insert into public.platform_verification_supervisors(user_id,active,granted_by,granted_at,revoked_at)
   values(target_user_id,true,target_actor_user_id,now(),null)
   on conflict(user_id) do update set active=true,granted_by=target_actor_user_id,granted_at=now(),revoked_at=null;
  if current_supervisor.user_id is null or not current_supervisor.active then
   insert into public.platform_verification_governance_events(actor_user_id,target_user_id,event_type,metadata)
    values(target_actor_user_id,target_user_id,'supervisor_granted',jsonb_build_object('active',true));
  end if;
 else
  if current_supervisor.user_id is null or not current_supervisor.active then
   raise exception 'Active supervisor grant not found' using errcode='P0002';
  end if;
  if (select count(*) from public.platform_verification_supervisors where active=true)<=1 then
   raise exception 'At least one active supervisor must remain' using errcode='55000';
  end if;
  update public.platform_verification_supervisors set active=false,revoked_at=now() where user_id=target_user_id;
  insert into public.platform_verification_governance_events(actor_user_id,target_user_id,event_type,metadata)
   values(target_actor_user_id,target_user_id,'supervisor_revoked',jsonb_build_object('active',false));
 end if;
end;
$fn$;
revoke all on function public.manage_platform_verification_supervisor(uuid,uuid,boolean) from public,anon,authenticated;
grant execute on function public.manage_platform_verification_supervisor(uuid,uuid,boolean) to service_role;

-- Serialize reviewer deactivation against dossier claims.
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
  where user_id=target_reviewer_user_id and active=true for share;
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
 values(doc.organization_id,new_id,doc.id,target_reviewer_user_id,'claimed',jsonb_build_object('due_at',deadline,'sla_hours',48));
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(doc.organization_id,target_reviewer_user_id,'organization.verification.review_claimed','organization_verification_document',doc.id,
  jsonb_build_object('assignment_id',new_id,'due_at',deadline));
 return query select new_id,target_reviewer_user_id,deadline,false;
end;
$$;
revoke all on function public.claim_organization_verification_document(uuid,uuid) from public,anon,authenticated;
grant execute on function public.claim_organization_verification_document(uuid,uuid) to service_role;

create or replace function public.get_trust_reviewer_assignment_counts(target_supervisor_user_id uuid,target_reviewer_ids uuid[])
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare result jsonb;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then raise exception 'Trusted supervisor workflow required' using errcode='42501'; end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then raise exception 'Active platform supervisor required' using errcode='42501'; end if;
 if coalesce(cardinality(target_reviewer_ids),0)>50 then raise exception 'At most 50 reviewer IDs can be aggregated per request' using errcode='22023'; end if;
 select coalesce(jsonb_object_agg(q.user_id::text,q.active_assignments),'{}'::jsonb) into result
 from (select requested.user_id,count(a.id) filter(where a.status='active')::integer active_assignments
  from unnest(coalesce(target_reviewer_ids,'{}'::uuid[])) requested(user_id)
  left join public.organization_verification_review_assignments a on a.reviewer_user_id=requested.user_id
  group by requested.user_id) q;
 return result;
end;
$fn$;
revoke all on function public.get_trust_reviewer_assignment_counts(uuid,uuid[]) from public,anon,authenticated;
grant execute on function public.get_trust_reviewer_assignment_counts(uuid,uuid[]) to service_role;
