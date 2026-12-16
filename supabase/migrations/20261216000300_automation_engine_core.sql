-- PACTORA automation engine core: tenant-scoped rules, immutable versions,
-- transactional event outbox and idempotent execution planning.
-- External delivery and action execution are intentionally separate worker phases.

create table public.automation_event_catalog (
  event_type text primary key,
  schema_version integer not null default 1 check (schema_version > 0),
  enabled boolean not null default true,
  description text not null,
  created_at timestamptz not null default now(),
  constraint automation_event_catalog_type_format
    check (event_type ~ '^[a-z][a-z0-9_]*\.[a-z][a-z0-9_]*$')
);

insert into public.automation_event_catalog(event_type, description) values
  ('contact.created', 'A contact was created'),
  ('contact.updated', 'A contact was updated'),
  ('contact.archived', 'A contact was archived'),
  ('document.uploaded', 'A document was uploaded'),
  ('document.version_created', 'A document version was created'),
  ('quote.issued', 'A quote was issued'),
  ('quote.accepted', 'A quote was accepted'),
  ('invoice.issued', 'An invoice was issued'),
  ('invoice.overdue', 'An invoice became overdue'),
  ('credit_note.issued', 'A credit note was issued'),
  ('payment.recorded', 'A payment was recorded'),
  ('refund.recorded', 'A refund was recorded'),
  ('expense.submitted', 'An expense was submitted'),
  ('expense.approved', 'An expense was approved'),
  ('expense.rejected', 'An expense was rejected'),
  ('contract.approval_requested', 'A contract approval was requested'),
  ('obligation.due_soon', 'A contract obligation is due soon'),
  ('obligation.overdue', 'A contract obligation is overdue'),
  ('contract.completed', 'A contract was completed'),
  ('signature.request_created', 'A signature request was created'),
  ('signature.signer_completed', 'A signer completed a signature'),
  ('signature.declined', 'A signature was declined'),
  ('signature.expired', 'A signature request expired'),
  ('verification.created', 'A verification record was created'),
  ('verification.revoked', 'A verification record was revoked'),
  ('subscription.payment_failed', 'A subscription payment failed'),
  ('usage.threshold_reached', 'An organization usage threshold was reached')
on conflict (event_type) do nothing;

create table public.automation_event_outbox (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  event_type text not null references public.automation_event_catalog(event_type) on delete restrict,
  schema_version integer not null check (schema_version > 0),
  actor_user_id uuid,
  subject_type text not null check (char_length(subject_type) between 1 and 80),
  subject_id uuid not null,
  correlation_id uuid not null default gen_random_uuid(),
  causation_id uuid,
  payload jsonb not null default '{}'::jsonb,
  state text not null default 'pending'
    check (state in ('pending','processing','processed','retry_wait','dead_letter')),
  attempts integer not null default 0 check (attempts >= 0),
  available_at timestamptz not null default now(),
  lease_token uuid,
  lease_expires_at timestamptz,
  processed_at timestamptz,
  last_error_code text,
  created_at timestamptz not null default now(),
  constraint automation_event_outbox_payload_size
    check (pg_column_size(payload) <= 32768),
  constraint automation_event_outbox_lease_pair
    check ((lease_token is null) = (lease_expires_at is null)),
  constraint automation_event_outbox_id_org_unique unique (id, organization_id),
  constraint automation_event_outbox_actor_member
    foreign key (organization_id, actor_user_id)
    references public.organization_memberships(organization_id, user_id)
    on delete restrict
);

create index automation_event_outbox_ready_idx
  on public.automation_event_outbox(available_at, created_at)
  where state in ('pending','retry_wait');
create index automation_event_outbox_org_created_idx
  on public.automation_event_outbox(organization_id, created_at desc);

create table public.automation_rules (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  name text not null,
  description text,
  enabled boolean not null default false,
  owner_id uuid not null,
  current_version_id uuid,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint automation_rules_name_length check (char_length(btrim(name)) between 2 and 120),
  constraint automation_rules_description_length check (description is null or char_length(description) <= 2000),
  constraint automation_rules_owner_member
    foreign key (organization_id, owner_id)
    references public.organization_memberships(organization_id, user_id)
    on delete restrict,
  constraint automation_rules_org_id_unique unique (organization_id, id)
);

create table public.automation_rule_versions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  rule_id uuid not null,
  version_number integer not null check (version_number > 0),
  trigger_type text not null check (trigger_type = 'event'),
  trigger_config jsonb not null,
  condition_tree jsonb not null default '{"op":"and","children":[]}'::jsonb,
  actions jsonb not null,
  created_by uuid not null,
  created_at timestamptz not null default now(),
  published_at timestamptz,
  constraint automation_rule_versions_rule_fk
    foreign key (organization_id, rule_id)
    references public.automation_rules(organization_id, id) on delete restrict,
  constraint automation_rule_versions_creator_member
    foreign key (organization_id, created_by)
    references public.organization_memberships(organization_id, user_id) on delete restrict,
  constraint automation_rule_versions_number_unique unique (rule_id, version_number),
  constraint automation_rule_versions_org_id_unique unique (organization_id, id),
  constraint automation_rule_versions_trigger_object
    check (jsonb_typeof(trigger_config) = 'object'),
  constraint automation_rule_versions_conditions_object
    check (jsonb_typeof(condition_tree) = 'object'),
  constraint automation_rule_versions_actions_array
    check (jsonb_typeof(actions) = 'array' and jsonb_array_length(actions) between 1 and 10)
);

alter table public.automation_rules
  add constraint automation_rules_current_version_fk
  foreign key (organization_id, current_version_id)
  references public.automation_rule_versions(organization_id, id)
  on delete restrict;

create table public.automation_executions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  rule_id uuid not null,
  rule_version_id uuid not null,
  event_id uuid not null references public.automation_event_outbox(id) on delete restrict,
  state text not null default 'queued'
    check (state in ('queued','evaluating','awaiting_approval','running','succeeded','partially_succeeded','failed','cancelled','expired')),
  correlation_id uuid not null,
  started_at timestamptz,
  finished_at timestamptz,
  failure_code text,
  created_at timestamptz not null default now(),
  constraint automation_executions_rule_fk
    foreign key (organization_id, rule_id)
    references public.automation_rules(organization_id, id) on delete restrict,
  constraint automation_executions_version_fk
    foreign key (organization_id, rule_version_id)
    references public.automation_rule_versions(organization_id, id) on delete restrict,
  constraint automation_executions_event_org_fk
    foreign key (event_id, organization_id)
    references public.automation_event_outbox(id, organization_id) on delete restrict,
  constraint automation_executions_idempotency unique (event_id, rule_version_id),
  constraint automation_executions_org_id_unique unique (organization_id, id)
);

create table public.automation_execution_actions (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  execution_id uuid not null,
  ordinal integer not null check (ordinal between 0 and 9),
  action_type text not null
    check (action_type in ('create_task','in_app_notice','request_approval')),
  action_config jsonb not null,
  idempotency_key text not null,
  state text not null default 'pending'
    check (state in ('pending','running','awaiting_approval','succeeded','failed','skipped','cancelled')),
  attempt_count integer not null default 0 check (attempt_count >= 0),
  output_reference jsonb,
  failure_code text,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  constraint automation_execution_actions_execution_fk
    foreign key (organization_id, execution_id)
    references public.automation_executions(organization_id, id) on delete restrict,
  constraint automation_execution_actions_ordinal_unique unique (execution_id, ordinal),
  constraint automation_execution_actions_idempotency unique (idempotency_key),
  constraint automation_execution_actions_config_object
    check (jsonb_typeof(action_config) = 'object')
);

alter table public.automation_event_catalog enable row level security;
alter table public.automation_event_outbox enable row level security;
alter table public.automation_rules enable row level security;
alter table public.automation_rule_versions enable row level security;
alter table public.automation_executions enable row level security;
alter table public.automation_execution_actions enable row level security;

revoke all on public.automation_event_catalog, public.automation_event_outbox,
  public.automation_rules, public.automation_rule_versions,
  public.automation_executions, public.automation_execution_actions
from anon, authenticated;

-- Trusted workers require explicit SQL privileges in addition to BYPASSRLS.
-- Browser roles remain denied; service-role access is never granted to anon/authenticated.
grant select on public.automation_event_catalog to service_role;
grant select, insert, update, delete on public.automation_event_outbox,
  public.automation_rules, public.automation_rule_versions,
  public.automation_executions, public.automation_execution_actions
to service_role;

grant select on public.automation_event_catalog to authenticated;
grant select on public.automation_rules, public.automation_rule_versions,
  public.automation_executions, public.automation_execution_actions to authenticated;

create policy automation_event_catalog_read on public.automation_event_catalog
for select to authenticated using (enabled);

create policy automation_rules_read on public.automation_rules
for select to authenticated using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = automation_rules.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy automation_rule_versions_read on public.automation_rule_versions
for select to authenticated using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = automation_rule_versions.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy automation_executions_read on public.automation_executions
for select to authenticated using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = automation_executions.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

create policy automation_execution_actions_read on public.automation_execution_actions
for select to authenticated using (
  exists (
    select 1 from public.organization_memberships m
    where m.organization_id = automation_execution_actions.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
      and m.role in ('owner','admin','manager')
  )
);

-- Domain transactions and trusted server functions call this function in the same
-- transaction as the business mutation. Browser roles cannot forge domain events.
create or replace function public.enqueue_automation_event(
  target_organization_id uuid,
  target_event_type text,
  target_subject_type text,
  target_subject_id uuid,
  target_payload jsonb default '{}'::jsonb,
  target_actor_user_id uuid default null,
  target_correlation_id uuid default null,
  target_causation_id uuid default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  created_event_id uuid;
  event_schema_version integer;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role'
     and pg_trigger_depth() = 0 then
    raise exception 'Trusted event producer required' using errcode = '42501';
  end if;

  select c.schema_version into event_schema_version
  from public.automation_event_catalog c
  where c.event_type = target_event_type and c.enabled;
  if not found then
    raise exception 'Event type is not allow-listed' using errcode = '22023';
  end if;
  if target_organization_id is null or target_subject_id is null
     or target_subject_type is null
     or char_length(target_subject_type) not between 1 and 80 then
    raise exception 'Invalid event subject or tenant' using errcode = '22023';
  end if;
  if target_payload is null or jsonb_typeof(target_payload) <> 'object'
     or pg_column_size(target_payload) > 32768 then
    raise exception 'Event payload must be a bounded JSON object' using errcode = '22023';
  end if;

  insert into public.automation_event_outbox(
    organization_id,event_type,schema_version,actor_user_id,subject_type,
    subject_id,correlation_id,causation_id,payload
  ) values (
    target_organization_id,target_event_type,event_schema_version,target_actor_user_id,
    target_subject_type,target_subject_id,coalesce(target_correlation_id,gen_random_uuid()),
    target_causation_id,target_payload
  ) returning id into created_event_id;
  return created_event_id;
end;
$$;

-- Only trusted server-side producers and database triggers may enqueue events.
revoke all on function public.enqueue_automation_event(uuid,text,text,uuid,jsonb,uuid,uuid,uuid)
from public, anon, authenticated;
grant execute on function public.enqueue_automation_event(uuid,text,text,uuid,jsonb,uuid,uuid,uuid)
to service_role;

-- First real domain producer: issuing a quote or invoice emits an outbox event
-- in the same transaction as the status transition.
create or replace function public.emit_sales_document_issued_automation_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  emitted_type text;
begin
  if old.status = 'draft' and new.status = 'sent'
     and new.document_type in ('invoice','quote') then
    emitted_type := case
      when new.document_type = 'invoice' then 'invoice.issued'
      else 'quote.issued'
    end;
    perform public.enqueue_automation_event(
      new.organization_id,
      emitted_type,
      'sales_document',
      new.id,
      jsonb_build_object(
        'document_type', new.document_type,
        'document_number', new.document_number,
        'currency', new.currency
      ),
      auth.uid(),
      null,
      null
    );
  end if;
  return new;
end;
$$;

drop trigger if exists sales_document_automation_event on public.sales_documents;
create trigger sales_document_automation_event
after update of status on public.sales_documents
for each row execute function public.emit_sales_document_issued_automation_event();

create or replace function public.save_automation_rule_version(
  target_organization_id uuid,
  target_rule_id uuid,
  target_name text,
  target_description text,
  target_trigger_config jsonb,
  target_condition_tree jsonb,
  target_actions jsonb,
  publish_version boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  rule_version_id uuid;
  next_version integer;
  event_type_value text;
  action_item jsonb;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id
      and m.user_id = actor_id and m.status = 'active'
      and m.role in ('owner','admin','manager')
  ) then
    raise exception 'Manager permission required' using errcode = '42501';
  end if;
  if target_name is null or char_length(btrim(target_name)) not between 2 and 120 then
    raise exception 'Rule name must contain 2 to 120 characters' using errcode = '22023';
  end if;
  if jsonb_typeof(target_trigger_config) <> 'object'
     or jsonb_typeof(target_condition_tree) <> 'object'
     or jsonb_typeof(target_actions) <> 'array'
     or jsonb_array_length(target_actions) not between 1 and 10 then
    raise exception 'Invalid automation rule configuration' using errcode = '22023';
  end if;
  event_type_value := target_trigger_config ->> 'event_type';
  if not exists (
    select 1 from public.automation_event_catalog c
    where c.event_type = event_type_value and c.enabled
  ) then
    raise exception 'Trigger event is not allow-listed' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(target_actions) a
    where jsonb_typeof(a) <> 'object'
       or coalesce(a ->> 'type','') not in ('create_task','in_app_notice','request_approval')
  ) then
    raise exception 'One or more actions are not permitted' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(target_actions) a
    where pg_column_size(a) > 8192
  ) then
    raise exception 'An action configuration is too large' using errcode = '22023';
  end if;

  if target_rule_id is null then
    insert into public.automation_rules(
      organization_id,name,description,owner_id,enabled
    ) values (
      target_organization_id,btrim(target_name),nullif(btrim(target_description),''),actor_id,false
    ) returning id into target_rule_id;
    insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
    values(target_organization_id,actor_id,'automation.rule_created','automation_rule',target_rule_id,
      jsonb_build_object('name',btrim(target_name)));
  else
    perform 1 from public.automation_rules r
    where r.id = target_rule_id and r.organization_id = target_organization_id
    for update;
    if not found then raise exception 'Automation rule not found' using errcode = 'P0002'; end if;
    update public.automation_rules
    set name = btrim(target_name),
        description = nullif(btrim(target_description),''),
        updated_at = now()
    where id = target_rule_id and organization_id = target_organization_id;
  end if;

  select coalesce(max(v.version_number),0) + 1 into next_version
  from public.automation_rule_versions v
  where v.rule_id = target_rule_id;

  insert into public.automation_rule_versions(
    organization_id,rule_id,version_number,trigger_type,trigger_config,
    condition_tree,actions,created_by,published_at
  ) values (
    target_organization_id,target_rule_id,next_version,'event',
    target_trigger_config,target_condition_tree,target_actions,actor_id,
    case when publish_version then now() else null end
  ) returning id into rule_version_id;

  update public.automation_rules
  set current_version_id = rule_version_id,
      enabled = publish_version,
      updated_at = now()
  where id = target_rule_id and organization_id = target_organization_id;

  if publish_version then
    insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
    values(target_organization_id,actor_id,'automation.rule_published','automation_rule',target_rule_id,
      jsonb_build_object('version_id',rule_version_id,'version_number',next_version));
  end if;
  return rule_version_id;
end;
$$;

revoke all on function public.save_automation_rule_version(uuid,uuid,text,text,jsonb,jsonb,jsonb,boolean)
from public, anon;
grant execute on function public.save_automation_rule_version(uuid,uuid,text,text,jsonb,jsonb,jsonb,boolean)
to authenticated;

create or replace function public.set_automation_rule_enabled(
  target_organization_id uuid,
  target_rule_id uuid,
  should_enable boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then raise exception 'Authentication required' using errcode = '28000'; end if;
  if not exists (
    select 1 from public.organization_memberships m
    where m.organization_id = target_organization_id and m.user_id = actor_id
      and m.status = 'active' and m.role in ('owner','admin','manager')
  ) then raise exception 'Manager permission required' using errcode = '42501'; end if;
  update public.automation_rules
  set enabled = should_enable, updated_at = now()
  where id = target_rule_id and organization_id = target_organization_id
    and (not should_enable or current_version_id is not null);
  if not found then raise exception 'Published automation rule not found' using errcode = 'P0002'; end if;
  if not should_enable then
    insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
    values(target_organization_id,actor_id,'automation.rule_disabled','automation_rule',target_rule_id,'{}'::jsonb);
  end if;
end;
$$;

revoke all on function public.set_automation_rule_enabled(uuid,uuid,boolean) from public, anon;
grant execute on function public.set_automation_rule_enabled(uuid,uuid,boolean) to authenticated;

-- A bounded service-role worker turns each outbox event into immutable-version
-- execution plans. Unique(event_id, rule_version_id) makes retries idempotent.
create or replace function public.dispatch_automation_outbox(batch_limit integer default 50)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  event_row public.automation_event_outbox%rowtype;
  rule_row record;
  processed integer := 0;
  planned integer := 0;
  inserted_count integer;
  lease_value uuid;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  if batch_limit is null or batch_limit < 1 or batch_limit > 100 then
    raise exception 'Batch limit must be between 1 and 100' using errcode = '22023';
  end if;

  for event_row in
    select e.* from public.automation_event_outbox e
    where e.state in ('pending','retry_wait')
      and e.available_at <= now()
    order by e.available_at,e.created_at
    limit batch_limit
    for update skip locked
  loop
    lease_value := gen_random_uuid();
    update public.automation_event_outbox
    set state = 'processing', attempts = attempts + 1,
        lease_token = lease_value, lease_expires_at = now() + interval '2 minutes'
    where id = event_row.id;

    for rule_row in
      select r.id as rule_id, r.organization_id, v.id as version_id, v.actions
      from public.automation_rules r
      join public.automation_rule_versions v
        on v.id = r.current_version_id and v.organization_id = r.organization_id
      where r.organization_id = event_row.organization_id
        and r.enabled and v.published_at is not null
        and v.trigger_config ->> 'event_type' = event_row.event_type
    loop
      insert into public.automation_executions(
        organization_id,rule_id,rule_version_id,event_id,state,correlation_id
      ) values (
        rule_row.organization_id,rule_row.rule_id,rule_row.version_id,
        event_row.id,'queued',event_row.correlation_id
      ) on conflict(event_id,rule_version_id) do nothing;
      get diagnostics inserted_count = row_count;
      if inserted_count > 0 then
        planned := planned + 1;
        insert into public.automation_execution_actions(
          organization_id,execution_id,ordinal,action_type,action_config,idempotency_key
        )
        select rule_row.organization_id, e.id, (a.ordinality - 1)::integer,
          a.item ->> 'type', a.item,
          e.id::text || ':' || (a.ordinality - 1)::text
        from public.automation_executions e
        cross join lateral jsonb_array_elements(rule_row.actions)
          with ordinality as a(item, ordinality)
        where e.event_id = event_row.id and e.rule_version_id = rule_row.version_id
        on conflict (idempotency_key) do nothing;
      end if;
    end loop;

    update public.automation_event_outbox
    set state = 'processed', processed_at = now(),
        lease_token = null, lease_expires_at = null, last_error_code = null
    where id = event_row.id and lease_token = lease_value;
    processed := processed + 1;
  end loop;

  return jsonb_build_object('events_processed',processed,'executions_planned',planned);
end;
$$;

revoke all on function public.dispatch_automation_outbox(integer)
from public, anon, authenticated;
grant execute on function public.dispatch_automation_outbox(integer) to service_role;

-- Expired claims are recoverable; only service workers can invoke the recovery RPC.
create or replace function public.recover_automation_outbox_leases()
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  recovered integer;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required' using errcode = '42501';
  end if;
  update public.automation_event_outbox
  set state = case when attempts >= 8 then 'dead_letter' else 'retry_wait' end,
      available_at = now() + make_interval(secs => least(3600, (power(2, least(attempts, 10))::integer))),
      lease_token = null, lease_expires_at = null,
      last_error_code = 'worker_lease_expired'
  where state = 'processing' and lease_expires_at < now();
  get diagnostics recovered = row_count;
  return recovered;
end;
$$;

revoke all on function public.recover_automation_outbox_leases() from public, anon, authenticated;
grant execute on function public.recover_automation_outbox_leases() to service_role;
