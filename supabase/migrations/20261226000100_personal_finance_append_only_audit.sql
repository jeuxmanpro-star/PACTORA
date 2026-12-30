-- Preserve a private, append-only history for personal finance changes.
create table if not exists public.personal_financial_entry_events (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_id uuid not null,
  event_type text not null check (event_type in ('created','updated','deleted')),
  before_data jsonb,
  after_data jsonb,
  occurred_at timestamptz not null default clock_timestamp(),
  constraint personal_financial_entry_events_snapshots_check check (
    (event_type = 'created' and before_data is null and after_data is not null)
    or (event_type = 'updated' and before_data is not null and after_data is not null)
    or (event_type = 'deleted' and before_data is not null and after_data is null)
  )
);
create index if not exists personal_financial_entry_events_user_entry_idx
  on public.personal_financial_entry_events(user_id, entry_id, occurred_at desc);
alter table public.personal_financial_entry_events enable row level security;
drop policy if exists personal_financial_entry_events_owner_read on public.personal_financial_entry_events;
create policy personal_financial_entry_events_owner_read
  on public.personal_financial_entry_events for select to authenticated
  using (user_id = (select auth.uid()));
revoke all on public.personal_financial_entry_events from public, anon, authenticated;
grant select on public.personal_financial_entry_events to authenticated;

create or replace function public.capture_personal_financial_entry_event()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $function$
declare
  v_user_id uuid;
  v_entry_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_event_type text;
begin
  if tg_op = 'INSERT' then
    v_user_id := new.user_id;
    v_entry_id := new.id;
    v_after := to_jsonb(new) - 'user_id';
    v_event_type := 'created';
  elsif tg_op = 'UPDATE' then
    v_user_id := new.user_id;
    v_entry_id := new.id;
    v_before := to_jsonb(old) - 'user_id';
    v_after := to_jsonb(new) - 'user_id';
    v_event_type := 'updated';
  else
    v_user_id := old.user_id;
    v_entry_id := old.id;
    v_before := to_jsonb(old) - 'user_id';
    v_event_type := 'deleted';
  end if;

  insert into public.personal_financial_entry_events(
    user_id, entry_id, event_type, before_data, after_data
  ) values (v_user_id, v_entry_id, v_event_type, v_before, v_after);

  if tg_op = 'DELETE' then return old; end if;
  return new;
end;
$function$;
revoke all on function public.capture_personal_financial_entry_event() from public, anon, authenticated;

drop trigger if exists personal_financial_entries_audit on public.personal_financial_entries;
create trigger personal_financial_entries_audit
  after insert or update or delete on public.personal_financial_entries
  for each row execute function public.capture_personal_financial_entry_event();
