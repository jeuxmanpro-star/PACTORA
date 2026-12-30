-- PACTORA CRM: sales opportunities and relationship timeline.
create table public.crm_opportunities (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 contact_id uuid not null,
 title text not null,
 description text,
 stage text not null default 'lead' check(stage in ('lead','qualified','proposal','negotiation','won','lost')),
 amount_minor bigint not null default 0 check(amount_minor>=0),
 currency_code text not null check(currency_code ~ '^[A-Z]{3}$'),
 probability integer not null default 10 check(probability between 0 and 100),
 expected_close_date date,
 source text,
 owner_id uuid references auth.users(id) on delete set null,
 lost_reason text,
 created_by uuid not null references auth.users(id) on delete restrict,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 closed_at timestamptz,
 constraint crm_opportunities_contact_org_fk foreign key(contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint crm_opportunities_id_org_unique unique (id,organization_id),
 constraint crm_opportunities_title check(char_length(trim(title)) between 2 and 180),
 constraint crm_opportunities_description check(description is null or char_length(description)<=5000),
 constraint crm_opportunities_source check(source is null or char_length(source)<=120),
 constraint crm_opportunities_lost_reason check(lost_reason is null or char_length(lost_reason)<=1000)
);
create index crm_opportunities_org_stage_idx on public.crm_opportunities(organization_id,stage,updated_at desc);
create index crm_opportunities_contact_idx on public.crm_opportunities(organization_id,contact_id,created_at desc);
alter table public.crm_opportunities enable row level security;
grant select,insert,update on public.crm_opportunities to authenticated;
create policy crm_opportunities_read on public.crm_opportunities for select to authenticated using(public.is_org_member(organization_id));
create policy crm_opportunities_insert on public.crm_opportunities for insert to authenticated with check(public.can_manage_org(organization_id) and created_by=auth.uid());
create policy crm_opportunities_update on public.crm_opportunities for update to authenticated using(public.can_manage_org(organization_id)) with check(public.can_manage_org(organization_id));

create table public.crm_activities (
 id uuid primary key default gen_random_uuid(),
 organization_id uuid not null references public.organizations(id) on delete restrict,
 contact_id uuid,
 opportunity_id uuid,
 activity_type text not null check(activity_type in ('call','meeting','note','task','email','whatsapp','other')),
 title text not null,
 details text,
 due_at timestamptz,
 completed_at timestamptz,
 created_by uuid not null references auth.users(id) on delete restrict,
 assigned_to uuid references auth.users(id) on delete set null,
 created_at timestamptz not null default now(),
 constraint crm_activities_contact_org_fk foreign key(contact_id,organization_id)
  references public.business_contacts(id,organization_id) on delete restrict,
 constraint crm_activities_opportunity_org_fk foreign key(opportunity_id,organization_id)
  references public.crm_opportunities(id,organization_id) on delete cascade,
 constraint crm_activities_title check(char_length(trim(title)) between 2 and 180),
 constraint crm_activities_details check(details is null or char_length(details)<=5000),
 constraint crm_activities_parent check(contact_id is not null or opportunity_id is not null)
);
create index crm_activities_org_recent_idx on public.crm_activities(organization_id,created_at desc);
create index crm_activities_due_idx on public.crm_activities(organization_id,due_at) where completed_at is null;
create index crm_activities_contact_idx on public.crm_activities(organization_id,contact_id,created_at desc);
alter table public.crm_activities enable row level security;
grant select,insert,update on public.crm_activities to authenticated;
create policy crm_activities_read on public.crm_activities for select to authenticated using(public.is_org_member(organization_id));
create policy crm_activities_insert on public.crm_activities for insert to authenticated with check(public.can_manage_org(organization_id) and created_by=auth.uid());
create policy crm_activities_update on public.crm_activities for update to authenticated using(public.can_manage_org(organization_id)) with check(public.can_manage_org(organization_id));

create or replace function public.crm_touch_opportunity_updated_at()
returns trigger language plpgsql set search_path=public as $$
begin new.updated_at=now(); return new; end; $$;
create trigger crm_opportunities_touch_updated_at before update on public.crm_opportunities
for each row execute function public.crm_touch_opportunity_updated_at();
