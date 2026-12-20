-- Customer receivables follow-up: payment promises, invoice disputes and reminder history.
create table public.receivable_followups (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  sales_document_id uuid not null,
  followup_type text not null check (followup_type in ('promise','dispute','reminder')),
  promise_date date,
  promise_amount_minor bigint,
  reason text,
  channel text,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint receivable_followups_document_org_fk foreign key (sales_document_id,organization_id)
    references public.sales_documents(id,organization_id) on delete restrict,
  constraint receivable_followups_promise_fields check (
    (followup_type='promise' and promise_date is not null and promise_amount_minor is not null and promise_amount_minor>0)
    or (followup_type<>'promise' and promise_date is null and promise_amount_minor is null)
  ),
  constraint receivable_followups_reason_length check (reason is null or char_length(reason)<=2000),
  constraint receivable_followups_channel check (channel is null or channel in ('email','phone','whatsapp','letter','in_person'))
);
create index receivable_followups_open_idx on public.receivable_followups(organization_id,sales_document_id,created_at desc) where resolved_at is null;
alter table public.receivable_followups enable row level security;
grant select,insert on public.receivable_followups to authenticated;\ngrant update (resolved_at) on public.receivable_followups to authenticated;
create policy receivable_followups_select_managers on public.receivable_followups
for select to authenticated using (public.can_manage_org(organization_id));
create policy receivable_followups_insert_managers on public.receivable_followups
for insert to authenticated with check (public.can_manage_org(organization_id) and created_by=auth.uid());
create policy receivable_followups_update_managers on public.receivable_followups
for update to authenticated using (public.can_manage_org(organization_id)) with check (public.can_manage_org(organization_id));
create or replace function public.guard_receivable_followup()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare doc_type text; doc_status text;
begin
 if not public.can_manage_org(new.organization_id) then raise exception 'Manager access required' using errcode='42501'; end if;
 select document_type,status into doc_type,doc_status from public.sales_documents
 where id=new.sales_document_id and organization_id=new.organization_id for update;
 if not found or doc_type<>'invoice' or doc_status in ('draft','void','rejected') then
   raise exception 'An issued invoice is required' using errcode='23514';
 end if;
 if tg_op='UPDATE' and (new.organization_id<>old.organization_id or new.sales_document_id<>old.sales_document_id or new.followup_type<>old.followup_type or new.created_by<>old.created_by) then
   raise exception 'Follow-up identity is immutable' using errcode='23514';
 end if;
 return new;
end; $$;
revoke all on function public.guard_receivable_followup() from public;
create trigger receivable_followups_guard before insert or update on public.receivable_followups
for each row execute function public.guard_receivable_followup();
create or replace function public.audit_receivable_followup()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
 insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
 values(new.organization_id,auth.uid(),'receivable.'||new.followup_type,'sales_document',new.sales_document_id,
 jsonb_build_object('followup_id',new.id,'promise_date',new.promise_date,'promise_amount_minor',new.promise_amount_minor,'channel',new.channel));
 return new;
end; $$;
revoke all on function public.audit_receivable_followup() from public;
create trigger receivable_followups_audit after insert on public.receivable_followups
for each row execute function public.audit_receivable_followup();
