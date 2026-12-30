-- Contact lifecycle audit: distinguish archival from ordinary edits.
-- Existing archived_at column and manager-only RLS policy are retained.
create or replace function public.audit_business_contact_change()
returns trigger language plpgsql security definer
set search_path = pg_catalog, public
as $$
declare
  event_action text;
begin
  if tg_op = 'INSERT' then
    event_action := 'contact.created';
  elsif old.archived_at is null and new.archived_at is not null then
    event_action := 'contact.archived';
  elsif old.archived_at is not null and new.archived_at is null then
    event_action := 'contact.restored';
  else
    event_action := 'contact.updated';
  end if;

  insert into public.audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, metadata)
  values (
    new.organization_id,
    auth.uid(),
    event_action,
    'business_contact',
    new.id,
    jsonb_build_object('kind', new.kind, 'display_name', new.display_name)
  );
  return new;
end;
$$;
revoke all on function public.audit_business_contact_change() from public;
