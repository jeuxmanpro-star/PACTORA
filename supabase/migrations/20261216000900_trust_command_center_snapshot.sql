-- Supervisor-only bounded snapshot for Trust Command Center.
create or replace function public.get_trust_command_center_snapshot(target_supervisor_user_id uuid)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public as $fn$
declare result jsonb;
begin
 if coalesce(current_setting('request.jwt.claim.role',true),'')<>'service_role' then
  raise exception 'Trusted supervisor workflow required' using errcode='42501';
 end if;
 if not exists(select 1 from public.platform_verification_supervisors where user_id=target_supervisor_user_id and active=true) then
  raise exception 'Active platform supervisor required' using errcode='42501';
 end if;
 select jsonb_build_object(
  'generated_at',now(),
  'totals',jsonb_build_object(
   'organizations',(select count(*) from public.organization_verification_profiles),
   'documents',(select count(*) from public.organization_verification_documents),
   'active_assignments',(select count(*) from public.organization_verification_review_assignments where status='active'),
   'overdue_assignments',(select count(*) from public.organization_verification_review_assignments where status='active' and due_at<now()),
   'completed_30d',(select count(*) from public.organization_verification_review_assignments where status='completed' and completed_at>=now()-interval '30 days'),
   'reviewers_active',(select count(*) from public.platform_verification_reviewers where active=true),
   'reviewers_supervisors',(select count(*) from public.platform_verification_supervisors where active=true)),
  'document_statuses',coalesce((select jsonb_agg(jsonb_build_object('status',q.status,'total',q.total) order by q.status) from (select status,count(*)::integer total from public.organization_verification_documents group by status) q),'[]'::jsonb),
  'trust_statuses',coalesce((select jsonb_agg(jsonb_build_object('status',q.assessment_status,'total',q.total) order by q.assessment_status) from (
   select assessment_status,count(*)::integer total from (select distinct on(organization_id) organization_id,assessment_status from public.organization_trust_assessments order by organization_id,assessed_at desc,id desc) latest group by assessment_status) q),'[]'::jsonb),
  'reviewers',coalesce((select jsonb_agg(jsonb_build_object('user_id',r.user_id,'display_name',r.display_name,'active_assignments',coalesce(m.active_assignments,0),'overdue_assignments',coalesce(m.overdue_assignments,0),'completed_30d',coalesce(m.completed_30d,0),'average_completion_hours',m.average_completion_hours) order by r.display_name)
   from public.platform_verification_reviewers r left join lateral (
    select count(*) filter(where a.status='active')::integer active_assignments,
     count(*) filter(where a.status='active' and a.due_at<now())::integer overdue_assignments,
     count(*) filter(where a.status='completed' and a.completed_at>=now()-interval '30 days')::integer completed_30d,
     avg(extract(epoch from(a.completed_at-a.assigned_at))/3600) filter(where a.status='completed' and a.completed_at>=now()-interval '30 days' and a.completed_at>=a.assigned_at) average_completion_hours
    from public.organization_verification_review_assignments a where a.reviewer_user_id=r.user_id) m on true where r.active=true),'[]'::jsonb),
  'reassignments',coalesce((select jsonb_agg(jsonb_build_object('event_id',e.id,'document_title',d.title,'organization_name',o.name,'actor_name',coalesce(actor.display_name,'Superviseur'),'created_at',e.created_at,'reason',e.metadata->>'reason','previous_reviewer',coalesce(prev.display_name,e.metadata->>'previous_reviewer_user_id'),'next_reviewer',coalesce(nxt.display_name,e.metadata->>'target_reviewer_user_id')) order by e.created_at desc)
   from (select * from public.organization_verification_review_assignment_events where event_type='reassigned' and metadata->>'direction'='to' order by created_at desc limit 25) e
   join public.organizations o on o.id=e.organization_id join public.organization_verification_documents d on d.id=e.document_id
   left join public.platform_verification_reviewers actor on actor.user_id=e.actor_user_id
   left join public.platform_verification_reviewers prev on prev.user_id=(e.metadata->>'previous_reviewer_user_id')::uuid
   left join public.organization_verification_review_assignments current_assignment on current_assignment.id=e.assignment_id
   left join public.platform_verification_reviewers nxt on nxt.user_id=current_assignment.reviewer_user_id),'[]'::jsonb)
 ) into result;
 return result;
end;
$fn$;
revoke all on function public.get_trust_command_center_snapshot(uuid) from public,anon,authenticated;
grant execute on function public.get_trust_command_center_snapshot(uuid) to service_role;
