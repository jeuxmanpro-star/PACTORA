-- Cloud backup for locally-created sales drafts. This is not a posted invoice.
create table if not exists public.offline_sales_drafts (
  id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  draft_type text not null check (draft_type in ('invoice','quote','proforma','purchase_order','delivery_note')),
  title text not null check (char_length(btrim(title)) between 1 and 180),
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  revision integer not null default 1 check (revision > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint offline_sales_drafts_payload_size check (octet_length(payload::text) <= 524288)
);

create index if not exists offline_sales_drafts_owner_recent
  on public.offline_sales_drafts (organization_id, user_id, updated_at desc);

alter table public.offline_sales_drafts enable row level security;
revoke all on public.offline_sales_drafts from public, anon, authenticated;
grant select on public.offline_sales_drafts to authenticated;

drop policy if exists offline_sales_drafts_read_owner on public.offline_sales_drafts;
create policy offline_sales_drafts_read_owner
  on public.offline_sales_drafts for select to authenticated
  using (
    user_id = (select auth.uid())
    and public.is_org_member(organization_id)
  );

create or replace function public.sync_offline_sales_draft(
  target_id uuid,
  target_organization_id uuid,
  target_draft_type text,
  target_title text,
  target_payload jsonb,
  target_expected_revision integer
)
returns integer
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
declare
  actor_id uuid := auth.uid();
  saved_revision integer;
begin
  if actor_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;
  if not public.can_edit_org(target_organization_id) then
    raise exception 'An editable organization role is required to sync drafts'
      using errcode = '42501';
  end if;
  if target_id is null
     or target_draft_type is null
     or target_draft_type not in ('invoice','quote','proforma','purchase_order','delivery_note')
     or target_title is null or char_length(btrim(target_title)) not between 1 and 180
     or target_payload is null or jsonb_typeof(target_payload) <> 'object'
     or octet_length(target_payload::text) > 524288
     or target_expected_revision is null or target_expected_revision < 0 then
    raise exception 'Invalid offline sales draft payload' using errcode = '22023';
  end if;

  if target_expected_revision = 0 then
    insert into public.offline_sales_drafts (
      id, organization_id, user_id, draft_type, title, payload, revision
    ) values (
      target_id, target_organization_id, actor_id, target_draft_type,
      btrim(target_title), target_payload, 1
    )
    on conflict (id) do nothing
    returning revision into saved_revision;
  else
    update public.offline_sales_drafts
    set draft_type = target_draft_type,
        title = btrim(target_title),
        payload = target_payload,
        revision = revision + 1,
        updated_at = now()
    where id = target_id
      and organization_id = target_organization_id
      and user_id = actor_id
      and revision = target_expected_revision
    returning revision into saved_revision;
  end if;

  if saved_revision is null then
    raise exception 'Offline draft revision conflict; reload the cloud copy before syncing'
      using errcode = '40001';
  end if;
  return saved_revision;
end;
$$;

revoke all on function public.sync_offline_sales_draft(uuid,uuid,text,text,jsonb,integer) from public, anon;
grant execute on function public.sync_offline_sales_draft(uuid,uuid,text,text,jsonb,integer) to authenticated;
