-- Grant the trusted server role the minimum read access required for owner-scoped exports.
-- RLS remains enabled; only server code using the service role receives these table privileges.
grant select on public.personal_documents to service_role;
grant select on public.personal_document_versions to service_role;
grant select on public.personal_document_events to service_role;
grant select on public.personal_document_reminders to service_role;
