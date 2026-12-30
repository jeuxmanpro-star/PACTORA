-- Owner/admin feedback triage. Members retain append-only access to their own submissions.
-- The database remains the authorization boundary even when requests bypass the UI.

grant update (status) on public.organization_feedback to authenticated;

create policy organization_feedback_admin_select
on public.organization_feedback
for select to authenticated
using (public.is_org_admin(organization_id));

create policy organization_feedback_admin_update_status
on public.organization_feedback
for update to authenticated
using (public.is_org_admin(organization_id))
with check (public.is_org_admin(organization_id));

create or replace function public.audit_organization_feedback_status_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if old.status is distinct from new.status then
    insert into public.audit_logs (
      organization_id, actor_user_id, action, entity_type, entity_id, metadata
    ) values (
      new.organization_id,
      auth.uid(),
      'feedback.status_changed',
      'organization_feedback',
      new.id,
      jsonb_build_object('from', old.status, 'to', new.status)
    );
  end if;
  return new;
end;
$$;

revoke all on function public.audit_organization_feedback_status_change() from public, anon, authenticated;

drop trigger if exists organization_feedback_status_audit on public.organization_feedback;
create trigger organization_feedback_status_audit
after update of status on public.organization_feedback
for each row execute function public.audit_organization_feedback_status_change();

comment on policy organization_feedback_admin_select on public.organization_feedback is
  'Only active organization owners and admins can review feedback from other members.';
comment on policy organization_feedback_admin_update_status on public.organization_feedback is
  'Only active organization owners and admins can change the feedback triage status.';
