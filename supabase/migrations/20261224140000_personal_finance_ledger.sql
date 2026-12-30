create table if not exists public.personal_financial_entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  entry_type text not null check (entry_type in ('income','expense')),
  amount_minor bigint not null check (amount_minor > 0 and amount_minor <= 1000000000000000),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  category text not null check (char_length(category) between 1 and 80),
  description text not null default '' check (char_length(description) <= 500),
  merchant text check (merchant is null or char_length(merchant) <= 160),
  payment_method text not null default 'other' check (payment_method in ('cash','mobile_money','bank_transfer','card','other')),
  occurred_on date not null default current_date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists personal_financial_entries_user_date_idx
  on public.personal_financial_entries(user_id, occurred_on desc, created_at desc);
create index if not exists personal_financial_entries_user_currency_idx
  on public.personal_financial_entries(user_id, currency_code, occurred_on desc);
alter table public.personal_financial_entries enable row level security;
drop policy if exists personal_financial_entries_owner_all on public.personal_financial_entries;
create policy personal_financial_entries_owner_all on public.personal_financial_entries
for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.personal_financial_entries to authenticated;
create or replace function public.set_personal_financial_entry_updated_at()
returns trigger language plpgsql set search_path = pg_catalog, public as $function$
begin new.updated_at = now(); return new; end;
$function$;
drop trigger if exists personal_financial_entries_updated_at on public.personal_financial_entries;
create trigger personal_financial_entries_updated_at before update on public.personal_financial_entries
for each row execute function public.set_personal_financial_entry_updated_at();
