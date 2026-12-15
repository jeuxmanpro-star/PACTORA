-- Personal document expiry reminders.
-- These records are independent of organization memberships and remain visible
-- only to the owning account. The daily cron uses the same service-only scheduler
-- infrastructure as contract obligation reminders.

create unique index if not exists personal_documents_id_owner_unique
  on public.personal_documents(id, owner_user_id);

create table public.personal_document_reminders (
  id uuid primary key default gen_random_uuid(),
  owner_user_id uuid not null references auth.users(id) on delete restrict,
  document_id uuid not null,
  expires_on date not null,
  checkpoint text not null check (checkpoint in (
    'expires_30d','expires_7d','expires_1d','expires_today',
    'overdue_1d','overdue_7d','overdue_30d'
  )),
  title text not null check (char_length(btrim(title)) between 2 and 140),
  body text not null check (char_length(btrim(body)) between 2 and 500),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  superseded_at timestamptz,
  unique(owner_user_id, document_id, expires_on, checkpoint),
  constraint personal_document_reminders_document_owner_fk
    foreign key (document_id, owner_user_id)
    references public.personal_documents(id, owner_user_id) on delete restrict,
  constraint personal_document_reminders_read_state check (
    read_at is null or read_at >= created_at
  )
);
create index personal_document_reminders_owner_created_idx
  on public.personal_document_reminders(owner_user_id, created_at desc);
create index personal_document_reminders_owner_unread_idx
  on public.personal_document_reminders(owner_user_id, created_at desc)
  where read_at is null and superseded_at is null;

alter table public.personal_document_reminders enable row level security;
revoke all on public.personal_document_reminders from anon, authenticated;
grant select on public.personal_document_reminders to authenticated;
create policy personal_document_reminders_select_owner
on public.personal_document_reminders
for select to authenticated
using (owner_user_id = auth.uid());

create or replace function public.mark_personal_document_reminder_read(
  target_reminder_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  update public.personal_document_reminders
  set read_at = coalesce(read_at, now())
  where id = target_reminder_id
    and owner_user_id = actor_id
    and superseded_at is null;

  if not found and not exists (
    select 1 from public.personal_document_reminders
    where id = target_reminder_id and owner_user_id = actor_id
  ) then
    raise exception 'Reminder not found' using errcode = 'P0002';
  end if;
end;
$$;
revoke all on function public.mark_personal_document_reminder_read(uuid)
from public, anon;
grant execute on function public.mark_personal_document_reminder_read(uuid)
to authenticated;

create or replace function public.process_personal_document_expiry_reminders(
  target_today date default null
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  item record;
  days_until_expiry integer;
  checkpoint_name text;
  reminder_title text;
  reminder_body text;
  created_count integer := 0;
  processed_count integer := 0;
  inserted_count integer;
  today_value date := coalesce(target_today, (now() at time zone 'UTC')::date);
begin
  if coalesce(auth.jwt() ->> 'role','') <> 'service_role' then
    raise exception 'Service role required to process personal reminders'
      using errcode = '42501';
  end if;

  -- Expiry edits and archival supersede stale unread reminders without deleting history.
  update public.personal_document_reminders r
  set superseded_at = now()
  from public.personal_documents d
  where d.id = r.document_id
    and r.owner_user_id = d.owner_user_id
    and r.superseded_at is null
    and (d.status <> 'active' or d.expires_on is distinct from r.expires_on);

  for item in
    select d.id as document_id, d.owner_user_id, d.title, d.expires_on
    from public.personal_documents d
    where d.status = 'active'
      and d.expires_on is not null
    order by d.expires_on, d.id
  loop
    days_until_expiry := item.expires_on - today_value;
    checkpoint_name := case
      when days_until_expiry between 28 and 30 then 'expires_30d'
      when days_until_expiry between 6 and 7 then 'expires_7d'
      when days_until_expiry between 1 and 2 then 'expires_1d'
      when days_until_expiry = 0 then 'expires_today'
      when days_until_expiry between -2 and -1 then 'overdue_1d'
      when days_until_expiry between -8 and -7 then 'overdue_7d'
      when days_until_expiry between -31 and -30 then 'overdue_30d'
      else null
    end;
    if checkpoint_name is null then
      continue;
    end if;
    processed_count := processed_count + 1;

    reminder_title := case checkpoint_name
      when 'expires_30d' then 'Document à renouveler sous 30 jours'
      when 'expires_7d' then 'Document à renouveler sous 7 jours'
      when 'expires_1d' then 'Votre document expire demain'
      when 'expires_today' then 'Votre document expire aujourd’hui'
      when 'overdue_1d' then 'Un document personnel a expiré'
      when 'overdue_7d' then 'Document expiré depuis 7 jours'
      when 'overdue_30d' then 'Document expiré depuis 30 jours'
    end;
    reminder_body := '« ' || item.title || ' » — date d’expiration : '
      || to_char(item.expires_on, 'DD/MM/YYYY') || '.';

    insert into public.personal_document_reminders(
      owner_user_id, document_id, expires_on, checkpoint, title, body
    ) values (
      item.owner_user_id, item.document_id, item.expires_on,
      checkpoint_name, reminder_title, reminder_body
    )
    on conflict (owner_user_id, document_id, expires_on, checkpoint)
    do update set
      superseded_at = null,
      read_at = case
        when public.personal_document_reminders.superseded_at is not null then null
        else public.personal_document_reminders.read_at
      end
    where public.personal_document_reminders.superseded_at is not null;
    get diagnostics inserted_count = row_count;
    created_count := created_count + inserted_count;
  end loop;

  return jsonb_build_object(
    'reminders_created', created_count,
    'documents_processed', processed_count,
    'processed_on', today_value
  );
end;
$$;
revoke all on function public.process_personal_document_expiry_reminders(date)
from public, anon, authenticated;
grant execute on function public.process_personal_document_expiry_reminders(date)
to service_role;
