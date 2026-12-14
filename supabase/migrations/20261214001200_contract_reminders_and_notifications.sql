-- In-app notifications and idempotent contract-obligation reminders.
-- Scheduled execution is restricted to the service-role JWT; user-facing reads and
-- acknowledgement are scoped to auth.uid().

create table public.user_notifications (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  user_id uuid not null references auth.users(id) on delete restrict,
  notification_type text not null check (notification_type in (
    'contract_approval','obligation_reminder','obligation_escalation'
  )),
  title text not null check (char_length(btrim(title)) between 2 and 140),
  body text not null check (char_length(btrim(body)) between 2 and 500),
  href text not null check (href ~ '^/app/[0-9a-fA-F-]{36}(/|#|$)' and char_length(href) <= 500),
  dedupe_key text not null check (char_length(dedupe_key) between 8 and 240),
  metadata jsonb not null default '{}'::jsonb check (jsonb_typeof(metadata) = 'object'),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  unique (user_id, dedupe_key)
);
create index user_notifications_user_created_idx
  on public.user_notifications(user_id, created_at desc);
create index user_notifications_user_unread_idx
  on public.user_notifications(user_id, created_at desc)
  where read_at is null;
create index user_notifications_org_created_idx
  on public.user_notifications(organization_id, created_at desc);

alter table public.user_notifications enable row level security;
revoke all on public.user_notifications from anon, authenticated;
grant select on public.user_notifications to authenticated;
grant update(read_at) on public.user_notifications to authenticated;
create policy user_notifications_select_own on public.user_notifications
for select to authenticated using (
  user_id = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = user_notifications.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
  )
);
create policy user_notifications_acknowledge_own on public.user_notifications
for update to authenticated using (
  user_id = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = user_notifications.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
  )
)
with check (
  user_id = auth.uid()
  and exists (
    select 1 from public.organization_memberships m
    where m.organization_id = user_notifications.organization_id
      and m.user_id = auth.uid() and m.status = 'active'
  )
);

create or replace function public.guard_user_notification_immutable()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  if tg_op = 'DELETE' then
    raise exception 'Notification history cannot be deleted' using errcode = '23514';
  end if;
  if new.id is distinct from old.id
     or new.organization_id is distinct from old.organization_id
     or new.user_id is distinct from old.user_id
     or new.notification_type is distinct from old.notification_type
     or new.title is distinct from old.title
     or new.body is distinct from old.body
     or new.href is distinct from old.href
     or new.dedupe_key is distinct from old.dedupe_key
     or new.metadata is distinct from old.metadata
     or new.created_at is distinct from old.created_at
     or old.read_at is not null
     or new.read_at is null then
    raise exception 'Only the first read acknowledgement may change a notification'
      using errcode = '23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_user_notification_immutable() from public;
create trigger user_notifications_immutable
before update or delete on public.user_notifications
for each row execute function public.guard_user_notification_immutable();

create or replace function public.mark_user_notification_read(target_notification_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  update public.user_notifications
  set read_at = now()
  where id = target_notification_id and user_id = actor_id and read_at is null
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = user_notifications.organization_id
        and m.user_id = actor_id and m.status = 'active'
    );
  if not found and not exists (
    select 1 from public.user_notifications n
    join public.organization_memberships m
      on m.organization_id = n.organization_id and m.user_id = n.user_id
    where n.id = target_notification_id and n.user_id = actor_id and m.status = 'active'
  ) then
    raise exception 'Notification not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.mark_user_notification_read(uuid) from public;
grant execute on function public.mark_user_notification_read(uuid) to authenticated;

create or replace function public.mark_all_user_notifications_read(target_organization_id uuid default null)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare actor_id uuid := auth.uid(); affected integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  update public.user_notifications
  set read_at = now()
  where user_id = actor_id and read_at is null
    and (target_organization_id is null or organization_id = target_organization_id)
    and exists (
      select 1 from public.organization_memberships m
      where m.organization_id = user_notifications.organization_id
        and m.user_id = actor_id and m.status = 'active'
    );
  get diagnostics affected = row_count;
  return affected;
end;
$$;
revoke all on function public.mark_all_user_notifications_read(uuid) from public;
grant execute on function public.mark_all_user_notifications_read(uuid) to authenticated;

-- Notify organization approvers when a manager submits a contract, then notify
-- the requester when the independent approver records a decision.
create or replace function public.notify_contract_approval_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  contract_row public.contracts%rowtype;
  notification_title text;
  notification_body text;
  notification_key text;
begin
  select * into contract_row
  from public.contracts
  where id = new.contract_id and organization_id = new.organization_id;
  if not found then return new; end if;

  if tg_op = 'INSERT' and new.status = 'pending' then
    insert into public.user_notifications(
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    )
    select new.organization_id,m.user_id,'contract_approval',
      'Contrat à examiner',
      'Le contrat ' || contract_row.contract_number || ' — ' || contract_row.title || ' attend votre validation.',
      '/app/' || new.organization_id::text || '/contracts#contract-' || new.contract_id::text,
      'contract-approval:' || new.id::text || ':pending',
      jsonb_build_object('contract_id',new.contract_id,'approval_id',new.id)
    from public.organization_memberships m
    where m.organization_id = new.organization_id
      and m.status = 'active' and m.role in ('owner','admin')
      and m.user_id <> new.requested_by
    on conflict (user_id,dedupe_key) do nothing;
    return new;
  end if;

  if tg_op = 'UPDATE' and old.status = 'pending'
     and new.status in ('approved','rejected') then
    notification_title := case when new.status = 'approved'
      then 'Contrat approuvé' else 'Contrat refusé' end;
    notification_body := case when new.status = 'approved'
      then 'Votre contrat ' || contract_row.contract_number || ' a été approuvé et activé.'
      else 'Votre contrat ' || contract_row.contract_number || ' a été refusé. Il reste en brouillon.' end;
    notification_key := 'contract-approval:' || new.id::text || ':' || new.status;
    insert into public.user_notifications(
      organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
    ) values (
      new.organization_id,new.requested_by,'contract_approval',
      notification_title,notification_body,
      '/app/' || new.organization_id::text || '/contracts#contract-' || new.contract_id::text,
      notification_key,
      jsonb_build_object('contract_id',new.contract_id,'approval_id',new.id,'decision',new.status)
    ) on conflict (user_id,dedupe_key) do nothing;
  end if;
  return new;
end;
$$;
revoke all on function public.notify_contract_approval_change() from public;
create trigger contract_approval_notifications
after insert or update on public.contract_approvals
for each row execute function public.notify_contract_approval_change();

-- The daily scheduler calls this function once. Date windows tolerate a missed
-- daily execution without sending the same reminder twice.
create or replace function public.process_contract_obligation_reminders(target_today date default null)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  recipient record;
  local_today date;
  days_until_due integer;
  reminder_kind text;
  reminder_title text;
  reminder_body text;
  reminder_type text;
  inserted_count integer;
  total_inserted integer := 0;
  processed_count integer := 0;
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to process scheduled reminders'
      using errcode = '42501';
  end if;

  for item in
    select o.id as obligation_id,o.organization_id,o.contract_id,o.title as obligation_title,
      o.due_date,o.responsible_user_id,c.owner_user_id,c.contract_number,c.title as contract_title,
      org.timezone
    from public.contract_obligations o
    join public.contracts c
      on c.id = o.contract_id and c.organization_id = o.organization_id
    join public.organizations org on org.id = o.organization_id
    where c.status = 'active'
      and o.status in ('open','in_progress')
      and o.due_date is not null
    order by o.due_date,o.id
  loop
    local_today := coalesce(
      target_today,
      (now() at time zone coalesce(nullif(item.timezone,''),'UTC'))::date
    );
    days_until_due := item.due_date - local_today;
    reminder_kind := case
      when days_until_due between 5 and 7 then 'due_7d'
      when days_until_due between 2 and 4 then 'due_3d'
      when days_until_due = 0 then 'due_today'
      when days_until_due between -2 and -1 then 'overdue_1d'
      when days_until_due between -8 and -7 then 'overdue_7d'
      when days_until_due between -31 and -30 then 'overdue_30d'
      else null
    end;
    if reminder_kind is null then continue; end if;
    processed_count := processed_count + 1;

    reminder_type := case when reminder_kind in ('overdue_7d','overdue_30d')
      then 'obligation_escalation' else 'obligation_reminder' end;
    reminder_title := case reminder_kind
      when 'due_7d' then 'Échéance à anticiper'
      when 'due_3d' then 'Échéance dans quelques jours'
      when 'due_today' then 'Échéance aujourd’hui'
      when 'overdue_1d' then 'Obligation en retard'
      when 'overdue_7d' then 'Escalade : retard d’au moins 7 jours'
      when 'overdue_30d' then 'Escalade : retard d’au moins 30 jours'
    end;
    reminder_body := '« ' || item.obligation_title || ' » — contrat '
      || item.contract_number || ' (' || item.contract_title || '), échéance '
      || to_char(item.due_date,'DD/MM/YYYY') || '.';

    for recipient in
      select distinct memberships.user_id
      from (
        select item.responsible_user_id as user_id
        union
        select item.owner_user_id
        union
        select m.user_id
        from public.organization_memberships m
        where m.organization_id = item.organization_id
          and m.status = 'active' and m.role in ('owner','admin')
          and reminder_kind in ('overdue_7d','overdue_30d')
      ) candidates
      join public.organization_memberships memberships
        on memberships.organization_id = item.organization_id
       and memberships.user_id = candidates.user_id
       and memberships.status = 'active'
      where candidates.user_id is not null
    loop
      insert into public.user_notifications(
        organization_id,user_id,notification_type,title,body,href,dedupe_key,metadata
      ) values (
        item.organization_id,recipient.user_id,reminder_type,reminder_title,reminder_body,
        '/app/' || item.organization_id::text || '/contracts#obligation-' || item.obligation_id::text,
        'obligation:' || item.obligation_id::text || ':' || item.due_date::text || ':' || reminder_kind,
        jsonb_build_object(
          'contract_id',item.contract_id,
          'obligation_id',item.obligation_id,
          'due_date',item.due_date,
          'days_until_due',days_until_due,
          'reminder_kind',reminder_kind
        )
      ) on conflict (user_id,dedupe_key) do nothing;
      get diagnostics inserted_count = row_count;
      total_inserted := total_inserted + inserted_count;
    end loop;
  end loop;

  return jsonb_build_object(
    'notifications_created',total_inserted,
    'obligations_processed',processed_count
  );
end;
$$;
revoke all on function public.process_contract_obligation_reminders(date) from public, anon, authenticated;
grant execute on function public.process_contract_obligation_reminders(date) to service_role;
