-- PACTORA accounting core: SYSCOHADA-ready chart of accounts and immutable double-entry journals.
-- Inspired by mature PostgreSQL ledger patterns; all posted balances derive from journal lines.

create table public.accounting_accounts (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  account_code varchar(12) not null,
  account_name text not null,
  account_class smallint not null check (account_class between 1 and 8),
  account_type text not null check (account_type in ('asset','liability','equity','income','expense')),
  normal_side text not null check (normal_side in ('debit','credit')),
  parent_account_id uuid,
  is_postable boolean not null default true,
  is_active boolean not null default true,
  is_system boolean not null default false,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  constraint accounting_accounts_code_format check (account_code ~ '^[0-9]{2,12}$'),
  constraint accounting_accounts_name_length check (char_length(trim(account_name)) between 2 and 160),
  constraint accounting_accounts_parent_fk foreign key(parent_account_id, organization_id)
    references public.accounting_accounts(id, organization_id) on delete restrict,
  constraint accounting_accounts_id_org_unique unique(id, organization_id),
  constraint accounting_accounts_org_code_unique unique(organization_id, account_code),
  constraint accounting_accounts_not_self_parent check(parent_account_id is null or parent_account_id <> id)
);
create index accounting_accounts_org_class_idx on public.accounting_accounts(organization_id, account_class, account_code);
alter table public.accounting_accounts enable row level security;
grant select on public.accounting_accounts to authenticated;
create policy accounting_accounts_member_read on public.accounting_accounts
  for select to authenticated using(public.is_org_member(organization_id));
revoke insert, update, delete on public.accounting_accounts from authenticated;

create table public.accounting_journals (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  journal_number bigint generated always as identity,
  entry_date date not null,
  currency varchar(3) not null check(currency ~ '^[A-Z]{3}$'),
  description text not null,
  source_type text,
  source_id uuid,
  idempotency_key text,
  status text not null default 'draft' check(status in ('draft','posted','reversed')),
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  posted_by uuid references auth.users(id) on delete restrict,
  posted_at timestamptz,
  reversal_of uuid,
  constraint accounting_journals_description check(char_length(trim(description)) between 3 and 500),
  constraint accounting_journals_idempotency check(idempotency_key is null or char_length(idempotency_key) between 8 and 160),
  constraint accounting_journals_source_type check(source_type is null or char_length(source_type) between 2 and 80),
  constraint accounting_journals_posting_state check(
    (status='draft' and posted_by is null and posted_at is null)
    or (status in ('posted','reversed') and posted_by is not null and posted_at is not null)
  ),
  constraint accounting_journals_id_org_unique unique(id,organization_id),
  constraint accounting_journals_org_number_unique unique(organization_id,journal_number),
  constraint accounting_journals_reversal_fk foreign key(reversal_of,organization_id)
    references public.accounting_journals(id,organization_id) on delete restrict,
  constraint accounting_journals_one_reversal unique(reversal_of),
  constraint accounting_journals_not_self_reversal check(reversal_of is null or reversal_of <> id)
);
create unique index accounting_journals_idempotency_unique
  on public.accounting_journals(organization_id,idempotency_key) where idempotency_key is not null;
create index accounting_journals_org_date_idx
  on public.accounting_journals(organization_id,entry_date desc,journal_number desc);
alter table public.accounting_journals enable row level security;
grant select on public.accounting_journals to authenticated;
create policy accounting_journals_member_read on public.accounting_journals
  for select to authenticated using(public.is_org_member(organization_id));
revoke insert, update, delete on public.accounting_journals from authenticated;

create table public.accounting_journal_lines (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  journal_id uuid not null,
  account_id uuid not null,
  line_number smallint not null check(line_number between 1 and 200),
  side text not null check(side in ('debit','credit')),
  amount_minor bigint not null check(amount_minor > 0 and amount_minor <= 9007199254740991),
  memo text,
  created_at timestamptz not null default now(),
  constraint accounting_journal_lines_journal_fk foreign key(journal_id,organization_id)
    references public.accounting_journals(id,organization_id) on delete restrict,
  constraint accounting_journal_lines_account_fk foreign key(account_id,organization_id)
    references public.accounting_accounts(id,organization_id) on delete restrict,
  constraint accounting_journal_lines_number_unique unique(journal_id,line_number),
  constraint accounting_journal_lines_memo check(memo is null or char_length(memo)<=500)
);
create index accounting_journal_lines_account_idx
  on public.accounting_journal_lines(organization_id,account_id,journal_id);
create index accounting_journal_lines_journal_idx
  on public.accounting_journal_lines(journal_id,line_number);
alter table public.accounting_journal_lines enable row level security;
grant select on public.accounting_journal_lines to authenticated;
create policy accounting_journal_lines_member_read on public.accounting_journal_lines
  for select to authenticated using(public.is_org_member(organization_id));
revoke insert, update, delete on public.accounting_journal_lines from authenticated;

create or replace function public.guard_accounting_account()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='DELETE' then
    raise exception 'Accounting accounts are historical records; deactivate instead' using errcode='23514';
  end if;
  if tg_op='UPDATE' and (
    new.organization_id is distinct from old.organization_id
    or new.account_code is distinct from old.account_code
    or new.account_class is distinct from old.account_class
    or new.account_type is distinct from old.account_type
    or new.normal_side is distinct from old.normal_side
    or new.parent_account_id is distinct from old.parent_account_id
    or new.is_system is distinct from old.is_system
    or new.created_by is distinct from old.created_by
    or new.created_at is distinct from old.created_at
  ) then
    raise exception 'Account identity is immutable; create a new account instead' using errcode='23514';
  end if;
  if tg_op='UPDATE' and old.is_system and new.account_name is distinct from old.account_name then
    raise exception 'System account labels are immutable' using errcode='23514';
  end if;
  if tg_op='UPDATE' and new.is_active is distinct from old.is_active
     and not public.can_manage_org(old.organization_id) then
    raise exception 'Manager role required to deactivate an account' using errcode='42501';
  end if;
  if tg_op='UPDATE' and new.is_postable is distinct from old.is_postable
     and not public.can_manage_org(old.organization_id) then
    raise exception 'Manager role required to change account posting settings' using errcode='42501';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_accounting_account() from public,anon,authenticated;
create trigger accounting_accounts_guard
before update or delete on public.accounting_accounts
for each row execute function public.guard_accounting_account();

create or replace function public.guard_accounting_journal_header()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if tg_op='DELETE' then
    raise exception 'Journal headers cannot be deleted; post a reversal instead' using errcode='23514';
  end if;
  if tg_op='UPDATE' then
    if old.status='draft' then
      if new.organization_id is distinct from old.organization_id
        or new.entry_date is distinct from old.entry_date
        or new.currency is distinct from old.currency
        or new.description is distinct from old.description
        or new.source_type is distinct from old.source_type
        or new.source_id is distinct from old.source_id
        or new.idempotency_key is distinct from old.idempotency_key
        or new.created_by is distinct from old.created_by
        or new.created_at is distinct from old.created_at
        or new.reversal_of is distinct from old.reversal_of then
        raise exception 'Journal content is immutable after creation' using errcode='23514';
      end if;
      if new.status<>'posted' or new.posted_by is distinct from auth.uid() or new.posted_at is null then
        raise exception 'A draft can only be posted by its authorized posting function' using errcode='42501';
      end if;
    elsif old.status='posted' and new.status='reversed' then
      if new.organization_id is distinct from old.organization_id
        or new.entry_date is distinct from old.entry_date
        or new.currency is distinct from old.currency
        or new.description is distinct from old.description
        or new.source_type is distinct from old.source_type
        or new.source_id is distinct from old.source_id
        or new.idempotency_key is distinct from old.idempotency_key
        or new.created_by is distinct from old.created_by
        or new.created_at is distinct from old.created_at
        or new.posted_by is distinct from old.posted_by
        or new.posted_at is distinct from old.posted_at
        or new.reversal_of is distinct from old.reversal_of
        or not public.can_manage_org(old.organization_id) then
        raise exception 'Invalid journal reversal state transition' using errcode='23514';
      end if;
    elsif old.status='posted' and new.status='posted' and old.reversal_of is null and new.reversal_of is not null then
      if new.organization_id is distinct from old.organization_id
        or new.entry_date is distinct from old.entry_date
        or new.currency is distinct from old.currency
        or new.description is distinct from old.description
        or new.source_type is distinct from old.source_type
        or new.source_id is distinct from old.source_id
        or new.idempotency_key is distinct from old.idempotency_key
        or new.created_by is distinct from old.created_by
        or new.created_at is distinct from old.created_at
        or new.posted_by is distinct from old.posted_by
        or new.posted_at is distinct from old.posted_at
        or not public.can_manage_org(old.organization_id) then
        raise exception 'Invalid journal reversal link' using errcode='23514';
      end if;
    else
      raise exception 'Posted journal headers are immutable' using errcode='23514';
    end if;
  end if;
  return new;
end;
$$;
revoke all on function public.guard_accounting_journal_header() from public,anon,authenticated;
create trigger accounting_journals_guard
before update or delete on public.accounting_journals
for each row execute function public.guard_accounting_journal_header();

create or replace function public.guard_accounting_journal_line()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare parent_status text; parent_org uuid;
begin
  if tg_op='DELETE' then
    select status,organization_id into parent_status,parent_org from public.accounting_journals where id=old.journal_id;
  else
    select status,organization_id into parent_status,parent_org from public.accounting_journals where id=new.journal_id;
  end if;
  if parent_status is distinct from 'draft' then
    raise exception 'Journal lines are immutable after posting' using errcode='23514';
  end if;
  if not public.can_manage_org(parent_org) then
    raise exception 'Manager role required to write journal lines' using errcode='42501';
  end if;
  if tg_op='DELETE' then return old; end if;
  if not exists(select 1 from public.accounting_accounts a
    where a.id=new.account_id and a.organization_id=new.organization_id
      and a.is_active and a.is_postable) then
    raise exception 'Journal line must target an active postable account in the same organization' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_accounting_journal_line() from public,anon,authenticated;
create trigger accounting_journal_lines_guard
before insert or update or delete on public.accounting_journal_lines
for each row execute function public.guard_accounting_journal_line();

create or replace function public.assert_accounting_journal_balanced(target_journal_id uuid)
returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare line_count bigint; debit_total numeric; credit_total numeric; journal_status text;
begin
  select status into journal_status from public.accounting_journals where id=target_journal_id;
  if not found or journal_status='draft' then return; end if;
  select count(*),
    coalesce(sum(amount_minor) filter(where side='debit'),0),
    coalesce(sum(amount_minor) filter(where side='credit'),0)
  into line_count,debit_total,credit_total
  from public.accounting_journal_lines where journal_id=target_journal_id;
  if line_count<2 or debit_total<=0 or debit_total<>credit_total then
    raise exception 'Posted journal must contain at least two lines and equal debit/credit totals (debit %, credit %)',debit_total,credit_total
      using errcode='23514';
  end if;
end;
$$;
revoke all on function public.assert_accounting_journal_balanced(uuid) from public,anon,authenticated;

create or replace function public.check_accounting_journal_balance_trigger()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare target_id uuid;
begin
  if tg_table_name='accounting_journals' then
    target_id:=coalesce(new.id,old.id);
  else
    target_id:=coalesce(new.journal_id,old.journal_id);
  end if;
  perform public.assert_accounting_journal_balanced(target_id);
  return null;
end;
$$;
revoke all on function public.check_accounting_journal_balance_trigger() from public,anon,authenticated;
create constraint trigger accounting_journal_header_balance
after insert or update on public.accounting_journals
deferrable initially deferred for each row
execute function public.check_accounting_journal_balance_trigger();
create constraint trigger accounting_journal_line_balance
after insert or update or delete on public.accounting_journal_lines
deferrable initially deferred for each row
execute function public.check_accounting_journal_balance_trigger();

create or replace function public.create_accounting_account(
  target_organization_id uuid,target_code text,target_name text,target_class smallint,
  target_type text,target_normal_side text,target_parent_id uuid default null,
  target_is_postable boolean default true
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare new_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_code is null or target_code !~ '^[0-9]{2,12}$'
    or target_name is null or char_length(trim(target_name)) not between 2 and 160
    or target_class not between 1 and 8
    or target_type not in ('asset','liability','equity','income','expense')
    or target_normal_side not in ('debit','credit') then
    raise exception 'Invalid accounting account definition' using errcode='22023';
  end if;
  if target_parent_id is not null and not exists(
    select 1 from public.accounting_accounts p where p.id=target_parent_id
      and p.organization_id=target_organization_id and not p.is_postable
  ) then raise exception 'Parent account must be a non-postable account in this organization' using errcode='23514'; end if;
  insert into public.accounting_accounts(
    organization_id,account_code,account_name,account_class,account_type,normal_side,
    parent_account_id,is_postable,created_by
  ) values(target_organization_id,target_code,trim(target_name),target_class,target_type,
    target_normal_side,target_parent_id,target_is_postable,auth.uid()) returning id into new_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'accounting.account_created','accounting_account',new_id,
    jsonb_build_object('code',target_code,'class',target_class,'type',target_type));
  return new_id;
end;
$$;
revoke all on function public.create_accounting_account(uuid,text,text,smallint,text,text,uuid,boolean) from public,anon;
grant execute on function public.create_accounting_account(uuid,text,text,smallint,text,text,uuid,boolean) to authenticated;

create or replace function public.install_syscohada_chart(target_organization_id uuid)
returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare inserted_count integer;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required to install the SYSCOHADA chart' using errcode='42501';
  end if;
  insert into public.accounting_accounts(
    organization_id,account_code,account_name,account_class,account_type,normal_side,is_postable,is_system,created_by
  )
  select target_organization_id,v.code,v.name,v.class_no,v.account_type,v.normal_side,true,true,auth.uid()
  from (values
    ('10','Capital',1,'equity','credit'),('11','Réserves',1,'equity','credit'),('12','Report à nouveau',1,'equity','credit'),
    ('13','Résultat net de l’exercice',1,'equity','credit'),('14','Subventions d’investissement',1,'equity','credit'),
    ('15','Provisions réglementées et fonds assimilés',1,'liability','credit'),('16','Emprunts et dettes assimilées',1,'liability','credit'),
    ('17','Dettes de location-acquisition',1,'liability','credit'),('18','Dettes liées à des participations',1,'liability','credit'),
    ('19','Provisions pour risques et charges',1,'liability','credit'),
    ('21','Immobilisations incorporelles',2,'asset','debit'),('22','Terrains',2,'asset','debit'),
    ('23','Bâtiments et installations techniques',2,'asset','debit'),('24','Matériel, mobilier et actifs biologiques',2,'asset','debit'),
    ('25','Avances et acomptes versés sur immobilisations',2,'asset','debit'),('26','Titres de participation',2,'asset','debit'),
    ('27','Autres immobilisations financières',2,'asset','debit'),('28','Amortissements',2,'asset','credit'),('29','Dépréciations des immobilisations',2,'asset','credit'),
    ('31','Marchandises',3,'asset','debit'),('32','Matières premières et fournitures liées',3,'asset','debit'),
    ('33','Autres approvisionnements',3,'asset','debit'),('34','Produits en cours',3,'asset','debit'),
    ('35','Services en cours',3,'asset','debit'),('36','Produits finis',3,'asset','debit'),('37','Produits intermédiaires et résiduels',3,'asset','debit'),
    ('38','Stocks en cours de route, en consignation ou en dépôt',3,'asset','debit'),('39','Dépréciations des stocks et encours',3,'asset','credit'),
    ('40','Fournisseurs et comptes rattachés',4,'liability','credit'),('41','Clients et comptes rattachés',4,'asset','debit'),
    ('42','Personnel',4,'liability','credit'),('43','Organismes sociaux',4,'liability','credit'),('44','État et collectivités publiques',4,'liability','credit'),
    ('45','Organismes internationaux',4,'liability','credit'),('46','Apporteurs, associés et groupe',4,'equity','credit'),
    ('47','Débiteurs et créditeurs divers',4,'asset','debit'),('48','Créances et dettes hors activités ordinaires',4,'asset','debit'),
    ('49','Dépréciations et provisions pour risques à court terme (tiers)',4,'asset','credit'),
    ('50','Titres de placement',5,'asset','debit'),('51','Valeurs à encaisser',5,'asset','debit'),
    ('52','Banques',5,'asset','debit'),('53','Établissements financiers et assimilés',5,'asset','debit'),
    ('54','Instruments de trésorerie',5,'asset','debit'),('55','Instruments de monnaie électronique',5,'asset','debit'),
    ('56','Banques, crédits de trésorerie et d’escompte',5,'liability','credit'),('57','Caisse',5,'asset','debit'),
    ('58','Régies d’avances, accréditifs et virements internes',5,'asset','debit'),('59','Dépréciations et provisions pour risques à court terme (trésorerie)',5,'asset','credit'),
    ('60','Achats et variations de stocks',6,'expense','debit'),('61','Transports',6,'expense','debit'),
    ('62','Services extérieurs',6,'expense','debit'),('63','Autres services extérieurs',6,'expense','debit'),
    ('64','Impôts et taxes',6,'expense','debit'),('65','Autres charges',6,'expense','debit'),
    ('66','Charges de personnel',6,'expense','debit'),('67','Frais financiers et charges assimilées',6,'expense','debit'),
    ('68','Dotations aux amortissements',6,'expense','debit'),('69','Dotations aux provisions et dépréciations',6,'expense','debit'),
    ('70','Ventes',7,'income','credit'),('71','Subventions d’exploitation',7,'income','credit'),
    ('72','Production immobilisée',7,'income','credit'),('73','Variations de stocks de biens et services produits',7,'income','credit'),
    ('75','Autres produits',7,'income','credit'),('77','Revenus financiers et assimilés',7,'income','credit'),
    ('78','Transferts de charges',7,'income','credit'),('79','Reprises de provisions et dépréciations',7,'income','credit'),
    ('81','Valeurs comptables des cessions d’immobilisations',8,'expense','debit'),('82','Produits des cessions d’immobilisations',8,'income','credit'),
    ('83','Charges hors activités ordinaires',8,'expense','debit'),('84','Produits hors activités ordinaires',8,'income','credit'),
    ('85','Dotations hors activités ordinaires',8,'expense','debit'),('86','Reprises de charges et provisions HAO',8,'income','credit'),
    ('87','Participation des travailleurs',8,'expense','debit'),('88','Subventions d’équilibre',8,'income','credit'),('89','Impôts sur le résultat',8,'expense','debit')
  ) as v(code,name,class_no,account_type,normal_side)
  where not exists(select 1 from public.accounting_accounts a
    where a.organization_id=target_organization_id and a.account_code=v.code);
  get diagnostics inserted_count = row_count;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,metadata)
  values(target_organization_id,auth.uid(),'accounting.syscohada_chart_installed','accounting_chart',
    jsonb_build_object('inserted_accounts',inserted_count,'standard','SYSCOHADA_REVISE'));
  return inserted_count;
end;
$$;
revoke all on function public.install_syscohada_chart(uuid) from public,anon;
grant execute on function public.install_syscohada_chart(uuid) to authenticated;

create or replace function public.post_accounting_journal(
  target_organization_id uuid,target_entry_date date,target_currency varchar,
  target_description text,target_lines jsonb,target_idempotency_key text default null,
  target_source_type text default null,target_source_id uuid default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare journal_id uuid; line_item jsonb; line_no integer:=0; prior_id uuid; debit_total numeric:=0; credit_total numeric:=0;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required to post accounting journals' using errcode='42501';
  end if;
  if target_entry_date is null or target_currency is null or upper(target_currency) !~ '^[A-Z]{3}$'
    or target_description is null or char_length(trim(target_description)) not between 3 and 500
    or target_lines is null or jsonb_typeof(target_lines)<>'array'
    or jsonb_array_length(target_lines)<2 or jsonb_array_length(target_lines)>200
    or (target_idempotency_key is not null and char_length(target_idempotency_key) not between 8 and 160) then
    raise exception 'Invalid accounting journal payload' using errcode='22023';
  end if;
  if target_idempotency_key is not null then
    select id into prior_id from public.accounting_journals
    where organization_id=target_organization_id and idempotency_key=target_idempotency_key;
    if prior_id is not null then return prior_id; end if;
  end if;
  insert into public.accounting_journals(
    organization_id,entry_date,currency,description,source_type,source_id,idempotency_key,created_by
  ) values(target_organization_id,target_entry_date,upper(target_currency),trim(target_description),
    target_source_type,target_source_id,target_idempotency_key,auth.uid()) returning id into journal_id;
  for line_item in select value from jsonb_array_elements(target_lines) loop
    line_no:=line_no+1;
    if jsonb_typeof(line_item)<>'object'
      or line_item->>'side' not in ('debit','credit')
      or coalesce(line_item->>'amount_minor','') !~ '^[1-9][0-9]{0,15}$'
      or (line_item->>'account_id') is null then
      raise exception 'Invalid accounting journal line %',line_no using errcode='22023';
    end if;
    if line_item->>'side'='debit' then debit_total:=debit_total+(line_item->>'amount_minor')::numeric;
    else credit_total:=credit_total+(line_item->>'amount_minor')::numeric; end if;
    insert into public.accounting_journal_lines(
      organization_id,journal_id,account_id,line_number,side,amount_minor,memo
    ) values(target_organization_id,journal_id,(line_item->>'account_id')::uuid,line_no,
      line_item->>'side',(line_item->>'amount_minor')::bigint,left(line_item->>'memo',500));
  end loop;
  if debit_total<=0 or debit_total<>credit_total then
    raise exception 'Journal is not balanced: debit %, credit %',debit_total,credit_total using errcode='23514';
  end if;
  update public.accounting_journals set status='posted',posted_by=auth.uid(),posted_at=now()
  where id=journal_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'accounting.journal_posted','accounting_journal',journal_id,
    jsonb_build_object('entry_date',target_entry_date,'currency',upper(target_currency),
      'line_count',line_no,'debit_total_minor',debit_total,'source_type',target_source_type));
  return journal_id;
end;
$$;
revoke all on function public.post_accounting_journal(uuid,date,varchar,text,jsonb,text,text,uuid) from public,anon;
grant execute on function public.post_accounting_journal(uuid,date,varchar,text,jsonb,text,text,uuid) to authenticated;

create or replace function public.reverse_accounting_journal(
  target_organization_id uuid,target_journal_id uuid,target_entry_date date,target_reason text
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare original public.accounting_journals%rowtype; reversal_id uuid; reversal_lines jsonb;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required to reverse accounting journals' using errcode='42501';
  end if;
  select * into original from public.accounting_journals
  where id=target_journal_id and organization_id=target_organization_id for update;
  if not found or original.status<>'posted' then
    raise exception 'Only a posted journal can be reversed' using errcode='23514';
  end if;
  select jsonb_agg(jsonb_build_object(
    'account_id',account_id,'side',case side when 'debit' then 'credit' else 'debit' end,
    'amount_minor',amount_minor,'memo','Contre-passation : '||coalesce(memo,'')
  ) order by line_number) into reversal_lines
  from public.accounting_journal_lines where journal_id=target_journal_id;
  reversal_id:=public.post_accounting_journal(
    target_organization_id,coalesce(target_entry_date,current_date),original.currency,
    'Contre-passation : '||left(coalesce(nullif(trim(target_reason),''),original.description),460),
    reversal_lines,null,'reversal',target_journal_id
  );
  update public.accounting_journals set status='reversed'
  where id=target_journal_id;
  update public.accounting_journals set reversal_of=target_journal_id
  where id=reversal_id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'accounting.journal_reversed','accounting_journal',target_journal_id,
    jsonb_build_object('reversal_journal_id',reversal_id,'reason',left(coalesce(target_reason,''),500)));
  return reversal_id;
end;
$$;
revoke all on function public.reverse_accounting_journal(uuid,uuid,date,text) from public,anon;
grant execute on function public.reverse_accounting_journal(uuid,uuid,date,text) to authenticated;

create or replace view public.accounting_trial_balance
with (security_barrier=true) as
select a.organization_id,a.id as account_id,a.account_code,a.account_name,a.account_class,
  a.account_type,a.normal_side,
  coalesce(sum(l.amount_minor) filter(where j.id is not null and l.side='debit'),0)::numeric as debit_total_minor,
  coalesce(sum(l.amount_minor) filter(where j.id is not null and l.side='credit'),0)::numeric as credit_total_minor,
  case when a.normal_side='debit'
    then coalesce(sum(case when j.id is not null and l.side='debit' then l.amount_minor when j.id is not null then -l.amount_minor else 0 end),0)
    else coalesce(sum(case when j.id is not null and l.side='credit' then l.amount_minor when j.id is not null then -l.amount_minor else 0 end),0)
  end::numeric as net_balance_minor
from public.accounting_accounts a
left join public.accounting_journal_lines l on l.account_id=a.id and l.organization_id=a.organization_id
left join public.accounting_journals j on j.id=l.journal_id and j.status in ('posted','reversed')
where public.is_org_member(a.organization_id)
group by a.organization_id,a.id,a.account_code,a.account_name,a.account_class,a.account_type,a.normal_side;
grant select on public.accounting_trial_balance to authenticated;

create or replace view public.accounting_general_ledger
with (security_barrier=true) as
select j.organization_id,j.id as journal_id,j.journal_number,j.entry_date,j.currency,j.description,
  j.status,l.id as line_id,l.line_number,l.account_id,a.account_code,a.account_name,l.side,
  l.amount_minor,l.memo,j.source_type,j.source_id,j.posted_at
from public.accounting_journals j
join public.accounting_journal_lines l on l.journal_id=j.id and l.organization_id=j.organization_id
join public.accounting_accounts a on a.id=l.account_id and a.organization_id=j.organization_id
where j.status in ('posted','reversed') and public.is_org_member(j.organization_id);
grant select on public.accounting_general_ledger to authenticated;

