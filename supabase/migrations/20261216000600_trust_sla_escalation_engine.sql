-- Persistent reviewer SLA escalations and private in-app notifications.
create table public.organization_verification_review_escalations (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 assignment_id uuid not null references public.organization_verification_review_assignments(id) on delete restrict,
 document_id uuid not null,
 reviewer_user_id uuid not null references public.platform_verification_reviewers(user_id) on delete restrict,
 escalation_level text not null check(escalation_level in ('warning_24h','overdue_48h','critical_72h')),
 threshold_at timestamptz not null,
 detected_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 foreign key(document_id,organization_id)
  references public.organization_verification_documents(id,organization_id) on delete restrict,
 unique(assignment_id,escalation_level)
);
create index organization_review_escalations_reviewer_idx
 on public.organization_verification_review_escalations(reviewer_user_id,detected_at desc);
create or replace function public.prevent_review_escalation_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $fn$
begin raise exception 'Reviewer SLA escalations are immutable' using errcode='55000'; end;
$fn$;
create trigger organization_verification_review_escalations_immutable
 before update or delete on public.organization_verification_review_escalations
 for each row execute function public.prevent_review_escalation_mutation();
alter table public.organization_verification_review_escalations enable row level security;
revoke all on public.organization_verification_review_escalations from public,anon,authenticated;
grant all on public.organization_verification_review_escalations to service_role;

create table public.platform_reviewer_notifications (
 id uuid primary key default gen_random_uuid(),
 reviewer_user_id uuid not null references public.platform_verification_reviewers(user_id) on delete restrict,
 escalation_id uuid not null references public.organization_verification_review_escalations(id) on delete restrict,
 assignment_id uuid not null references public.organization_verification_review_assignments(id) on delete restrict,
 notification_type text not null check(notification_type in ('sla_warning','sla_overdue','sla_critical')),
 title text not null,
 body text not null,
 created_at timestamptz not null default now(),
 read_at timestamptz,
 unique(reviewer_user_id,escalation_id)
);
create index platform_reviewer_notifications_inbox_idx
 on public.platform_reviewer_notifications(reviewer_user_id,read_at,created_at desc);
alter table public.platform_reviewer_notifications enable row level security;
revoke all on public.platform_reviewer_notifications from public,anon,authenticated;
grant all on public.platform_reviewer_notifications to service_role;

create table public.platform_reviewer_notification_events (
 id uuid primary key default gen_random_uuid(),
 notification_id uuid not null references public.platform_reviewer_notifications(id) on delete restrict,
 reviewer_user_id uuid not null references public.platform_verification_reviewers(user_id) on delete restrict,
 event_type text not null check(event_type in ('created','read')),
 metadata jsonb not null default '{}'::jsonb check(jsonb_typeof(metadata)='object'),
 created_at timestamptz not null default now()
);
create index platform_reviewer_notification_events_idx
 on public.platform_reviewer_notification_events(notification_id,created_at desc);
alter table public.platform_reviewer_notification_events enable row level security;
revoke all on public.platform_reviewer_notification_events from public,anon,authenticated;
grant select,insert on public.platform_reviewer_notification_events to service_role;

create or replace function public.prevent_platform_reviewer_notification_event_mutation()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin raise exception 'Reviewer notification events are append-only' using errcode='55000'; end;
$$;
create trigger platform_reviewer_notification_events_immutable
 before update or delete on public.platform_reviewer_notification_events
 for each row execute function public.prevent_platform_reviewer_notification_event_mutation();

create or replace function public.process_organization_verification_review_escalations(
 target_now timestamptz default now()
) returns table(created_escalations integer,created_notifications integer)
language plpgsql security definer set search_path=pg_catalog,public as $$
declare item record; stage text; kind text; label text; threshold timestamptz;
 escalation_id uuid; escalation_count integer:=0; notification_count integer:=0;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted platform operations required' using errcode='42501';
 end if;
 for item in
  select a.id,a.organization_id,a.document_id,a.reviewer_user_id,a.assigned_at,a.due_at,
         d.title as document_title,o.name as organization_name
  from public.organization_verification_review_assignments a
  join public.organization_verification_documents d on d.id=a.document_id
  join public.organizations o on o.id=a.organization_id
  join public.platform_verification_reviewers r on r.user_id=a.reviewer_user_id and r.active=true
  where a.status='active' and d.status in ('uploaded','under_review','replacement_requested')
   and target_now>=a.assigned_at+interval '24 hours'
  order by a.due_at asc
  for update of a
 loop
  for stage,threshold in
   select v.level,v.threshold_at from (values
    ('warning_24h'::text,item.assigned_at+interval '24 hours'),
    ('overdue_48h'::text,item.due_at),
    ('critical_72h'::text,item.assigned_at+interval '72 hours')
   ) as v(level,threshold_at)
   where target_now>=v.threshold_at
  loop
   kind:=case stage when 'critical_72h' then 'sla_critical'
    when 'overdue_48h' then 'sla_overdue' else 'sla_warning' end;
   label:=case stage when 'critical_72h' then 'SLA critique : 24 h de dépassement'
    when 'overdue_48h' then 'SLA dépassé : échéance de 48 h'
    else 'Rappel SLA : 24 h écoulées' end;
   insert into public.organization_verification_review_escalations
    (organization_id,assignment_id,document_id,reviewer_user_id,escalation_level,threshold_at,detected_at)
   values(item.organization_id,item.id,item.document_id,item.reviewer_user_id,stage,threshold,target_now)
   on conflict(assignment_id,escalation_level) do nothing
   returning id into escalation_id;
   if escalation_id is not null then
    escalation_count:=escalation_count+1;
    insert into public.platform_reviewer_notifications
     (reviewer_user_id,escalation_id,assignment_id,notification_type,title,body)
    values(item.reviewer_user_id,escalation_id,item.id,kind,label,
     coalesce(item.document_title,'Pièce institutionnelle')||' · '||
     coalesce(item.organization_name,'Organisation')||' · affectation depuis '||
     to_char(item.assigned_at at time zone 'UTC','YYYY-MM-DD HH24:MI')||' UTC')
    on conflict(reviewer_user_id,escalation_id) do nothing;
    if found then
     notification_count:=notification_count+1;
     insert into public.platform_reviewer_notification_events(notification_id,reviewer_user_id,event_type,metadata)
     select n.id,item.reviewer_user_id,'created',jsonb_build_object('escalation_level',stage)
     from public.platform_reviewer_notifications n
     where n.escalation_id=escalation_id and n.reviewer_user_id=item.reviewer_user_id;
     insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
     values(item.organization_id,null,'organization.verification.review_sla_escalated',
      'organization_verification_document',item.document_id,
      jsonb_build_object('assignment_id',item.id,'reviewer_user_id',item.reviewer_user_id,
       'escalation_level',stage,'threshold_at',threshold));
    end if;
   end if;
   escalation_id:=null;
  end loop;
 end loop;
 return query select escalation_count,notification_count;
end;
$$;
revoke all on function public.process_organization_verification_review_escalations(timestamptz) from public,anon,authenticated;
grant execute on function public.process_organization_verification_review_escalations(timestamptz) to service_role;

create or replace function public.acknowledge_platform_reviewer_notification(
 target_notification_id uuid,target_reviewer_user_id uuid
) returns boolean language plpgsql security definer set search_path=pg_catalog,public as $$
declare changed integer;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted platform operations required' using errcode='42501';
 end if;
 if not exists(select 1 from public.platform_verification_reviewers
  where user_id=target_reviewer_user_id and active=true) then
  raise exception 'Active platform reviewer required' using errcode='42501';
 end if;
 update public.platform_reviewer_notifications set read_at=now()
  where id=target_notification_id and reviewer_user_id=target_reviewer_user_id and read_at is null;
 get diagnostics changed=row_count;
 if changed>0 then
  insert into public.platform_reviewer_notification_events(notification_id,reviewer_user_id,event_type)
  values(target_notification_id,target_reviewer_user_id,'read');
 end if;
 return changed>0;
end;
$$;
revoke all on function public.acknowledge_platform_reviewer_notification(uuid,uuid) from public,anon,authenticated;
grant execute on function public.acknowledge_platform_reviewer_notification(uuid,uuid) to service_role;
