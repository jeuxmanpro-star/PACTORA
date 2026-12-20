-- PACTORA customer communications: outbound email ledger and reusable organization templates.
create table public.customer_messages (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 contact_id uuid,
 channel text not null check(channel in ('email','whatsapp')),
 direction text not null default 'outbound' check(direction in ('outbound','inbound')),
 recipient text not null,
 subject text,
 body text not null,
 status text not null default 'queued' check(status in ('queued','sent','delivered','failed','received')),
 provider text,
 provider_message_id text,
 error_message text,
 sent_by uuid references auth.users(id) on delete restrict,
 sent_at timestamptz,
 created_at timestamptz not null default now(),
 constraint customer_messages_contact_org_fk foreign key(contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint customer_messages_recipient check(char_length(recipient) between 3 and 320),
 constraint customer_messages_subject check(subject is null or char_length(subject)<=240),
 constraint customer_messages_body check(char_length(body) between 1 and 20000),
 constraint customer_messages_error check(error_message is null or char_length(error_message)<=1000)
);
create index customer_messages_org_recent_idx on public.customer_messages(organization_id,created_at desc);
create index customer_messages_contact_idx on public.customer_messages(organization_id,contact_id,created_at desc);
alter table public.customer_messages enable row level security;
grant select,insert on public.customer_messages to authenticated;
grant update(status,provider,provider_message_id,error_message,sent_at) on public.customer_messages to authenticated;
create policy customer_messages_select_managers on public.customer_messages
 for select to authenticated using(public.can_manage_org(organization_id));
create policy customer_messages_insert_managers on public.customer_messages
 for insert to authenticated with check(public.can_manage_org(organization_id) and sent_by=auth.uid() and direction='outbound');
create policy customer_messages_update_managers on public.customer_messages
 for update to authenticated using(public.can_manage_org(organization_id)) with check(public.can_manage_org(organization_id));
create table public.communication_templates(
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 name text not null,
 channel text not null check(channel in ('email','whatsapp')),
 subject text,
 body text not null,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 constraint communication_templates_name check(char_length(trim(name)) between 2 and 100),
 constraint communication_templates_body check(char_length(body) between 1 and 10000),
 constraint communication_templates_subject check(subject is null or char_length(subject)<=240)
);
create index communication_templates_org_idx on public.communication_templates(organization_id,channel,name);
alter table public.communication_templates enable row level security;
grant select,insert,update,delete on public.communication_templates to authenticated;
create policy communication_templates_select on public.communication_templates
 for select to authenticated using(public.is_org_member(organization_id));
create policy communication_templates_insert on public.communication_templates
 for insert to authenticated with check(public.can_manage_org(organization_id) and created_by=auth.uid());
create policy communication_templates_update on public.communication_templates
 for update to authenticated using(public.can_manage_org(organization_id)) with check(public.can_manage_org(organization_id));
create policy communication_templates_delete on public.communication_templates
 for delete to authenticated using(public.can_manage_org(organization_id));
