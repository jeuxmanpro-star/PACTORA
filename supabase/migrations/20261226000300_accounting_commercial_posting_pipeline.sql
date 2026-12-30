-- PACTORA: automatic, idempotent accounting postings for issued sales invoices and receipts.
-- Operational documents remain the source of truth; posted ledger rows are immutable.
-- Posting follows the ERP pattern: invoice creates receivable/revenue/tax; receipt settles receivable.

alter table public.accounting_journals
  add column if not exists idempotency_fingerprint text;

create table public.accounting_account_mappings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  mapping_key text not null check (mapping_key in (
    'customer_receivable','sales_revenue','output_tax','cash','bank','mobile_money','card_clearing'
  )),
  account_id uuid not null,
  created_by uuid not null references auth.users(id) on delete restrict,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounting_account_mappings_account_fk
    foreign key(account_id,organization_id)
    references public.accounting_accounts(id,organization_id) on delete restrict,
  constraint accounting_account_mappings_org_key_unique unique(organization_id,mapping_key)
);
alter table public.accounting_account_mappings enable row level security;
grant select on public.accounting_account_mappings to authenticated;
create policy accounting_account_mappings_member_read
  on public.accounting_account_mappings for select to authenticated
  using(public.is_org_member(organization_id));
revoke insert,update,delete on public.accounting_account_mappings from authenticated;

create table public.accounting_source_postings (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id) on delete restrict,
  source_type text not null check(source_type in ('sales_invoice','sales_payment')),
  source_id uuid not null,
  status text not null default 'pending_configuration'
    check(status in ('pending_configuration','posted')),
  journal_id uuid,
  last_attempt_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint accounting_source_postings_source_unique unique(organization_id,source_type,source_id),
  constraint accounting_source_postings_journal_fk
    foreign key(journal_id,organization_id)
    references public.accounting_journals(id,organization_id) on delete restrict,
  constraint accounting_source_postings_state check(
    (status='pending_configuration' and journal_id is null)
    or (status='posted' and journal_id is not null)
  )
);
create index accounting_source_postings_pending_idx
  on public.accounting_source_postings(organization_id,created_at)
  where status='pending_configuration';
alter table public.accounting_source_postings enable row level security;
grant select on public.accounting_source_postings to authenticated;
create policy accounting_source_postings_member_read
  on public.accounting_source_postings for select to authenticated
  using(public.is_org_member(organization_id));
revoke insert,update,delete on public.accounting_source_postings from authenticated;

create or replace function public.set_accounting_account_mapping(
  target_organization_id uuid,target_mapping_key text,target_account_id uuid
) returns void language plpgsql security definer set search_path=pg_catalog,public as $$
declare expected_class smallint; expected_type text;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required to configure accounting mappings' using errcode='42501';
  end if;
  select case target_mapping_key
    when 'customer_receivable' then 4
    when 'sales_revenue' then 7
    when 'output_tax' then 4
    when 'cash' then 5
    when 'bank' then 5
    when 'mobile_money' then 5
    when 'card_clearing' then 5
    else null end
  into expected_class;
  expected_type:=case target_mapping_key
    when 'customer_receivable' then 'asset'
    when 'sales_revenue' then 'income'
    when 'output_tax' then 'liability'
    when 'cash' then 'asset'
    when 'bank' then 'asset'
    when 'mobile_money' then 'asset'
    when 'card_clearing' then 'asset'
    else null end;
  if expected_class is null then
    raise exception 'Unsupported accounting mapping key' using errcode='22023';
  end if;
  if not exists(
    select 1 from public.accounting_accounts a
    where a.id=target_account_id and a.organization_id=target_organization_id
      and a.account_class=expected_class and a.account_type=expected_type
      and a.is_active and a.is_postable
  ) then
    raise exception 'Selected account has an incompatible class/type or is not postable' using errcode='23514';
  end if;
  insert into public.accounting_account_mappings(
    organization_id,mapping_key,account_id,created_by
  ) values(target_organization_id,target_mapping_key,target_account_id,auth.uid())
  on conflict(organization_id,mapping_key) do update
    set account_id=excluded.account_id,updated_at=now();
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,metadata)
  values(target_organization_id,auth.uid(),'accounting.mapping_configured','accounting_account_mapping',
    jsonb_build_object('mapping_key',target_mapping_key,'account_id',target_account_id));
end;
$$;
revoke all on function public.set_accounting_account_mapping(uuid,text,uuid) from public,anon;
grant execute on function public.set_accounting_account_mapping(uuid,text,uuid) to authenticated;

-- Replace the journal posting RPC with a transaction-scoped idempotency lock.
-- Reusing a key with a different payload is rejected rather than silently returning another voucher.
create or replace function public.post_accounting_journal(
  target_organization_id uuid,target_entry_date date,target_currency varchar,
  target_description text,target_lines jsonb,target_idempotency_key text default null,
  target_source_type text default null,target_source_id uuid default null
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  journal_id uuid; line_item jsonb; line_no integer:=0; prior_id uuid;
  prior_fingerprint text; request_fingerprint text;
  debit_total numeric:=0; credit_total numeric:=0;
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
  request_fingerprint:=md5(jsonb_build_object(
    'entry_date',target_entry_date,'currency',upper(target_currency),
    'description',trim(target_description),'lines',target_lines,
    'source_type',target_source_type,'source_id',target_source_id
  )::text);
  if target_idempotency_key is not null then
    perform pg_advisory_xact_lock(hashtextextended(target_organization_id::text||':'||target_idempotency_key,0));
    select id,idempotency_fingerprint into prior_id,prior_fingerprint
    from public.accounting_journals
    where organization_id=target_organization_id and idempotency_key=target_idempotency_key;
    if prior_id is not null then
      if prior_fingerprint is not null and prior_fingerprint<>request_fingerprint then
        raise exception 'Idempotency key was already used with a different journal payload' using errcode='23505';
      end if;
      return prior_id;
    end if;
  end if;
  insert into public.accounting_journals(
    organization_id,entry_date,currency,description,source_type,source_id,
    idempotency_key,idempotency_fingerprint,created_by
  ) values(target_organization_id,target_entry_date,upper(target_currency),trim(target_description),
    target_source_type,target_source_id,target_idempotency_key,request_fingerprint,auth.uid())
  returning id into journal_id;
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
      'line_count',line_no,'debit_total_minor',debit_total,'source_type',target_source_type,
      'source_id',target_source_id));
  return journal_id;
end;
$$;
revoke all on function public.post_accounting_journal(uuid,date,varchar,text,jsonb,text,text,uuid) from public,anon;
grant execute on function public.post_accounting_journal(uuid,date,varchar,text,jsonb,text,text,uuid) to authenticated;

create or replace function public.process_accounting_source_posting(
  target_organization_id uuid,target_source_type text,target_source_id uuid
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  posting public.accounting_source_postings%rowtype;
  invoice public.sales_documents%rowtype;
  payment public.sales_payments%rowtype;
  receivable_id uuid; revenue_id uuid; tax_id uuid; treasury_id uuid;
  subtotal bigint; tax_total bigint; total bigint; posting_date date;
  currency_code varchar(3); description_text text; method_key text;
  lines jsonb; new_journal_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required to process accounting source postings' using errcode='42501';
  end if;
  if target_source_type not in ('sales_invoice','sales_payment') then
    raise exception 'Unsupported accounting source type' using errcode='22023';
  end if;
  insert into public.accounting_source_postings(organization_id,source_type,source_id)
  values(target_organization_id,target_source_type,target_source_id)
  on conflict(organization_id,source_type,source_id) do nothing;
  select * into posting from public.accounting_source_postings
  where organization_id=target_organization_id and source_type=target_source_type
    and source_id=target_source_id for update;
  if posting.status='posted' then return posting.journal_id; end if;

  select m.account_id into receivable_id from public.accounting_account_mappings m
  where m.organization_id=target_organization_id and m.mapping_key='customer_receivable';
  if receivable_id is null then
    update public.accounting_source_postings set status='pending_configuration',
      last_attempt_at=now(),updated_at=now() where id=posting.id;
    return null;
  end if;

  if target_source_type='sales_invoice' then
    select * into invoice from public.sales_documents d
    where d.id=target_source_id and d.organization_id=target_organization_id
      and d.document_type='invoice'
      and d.status in ('sent','accepted','partially_paid','paid','overdue');
    if not found then
      update public.accounting_source_postings set status='pending_configuration',
        last_attempt_at=now(),updated_at=now() where id=posting.id;
      return null;
    end if;
    select coalesce(sum(l.line_subtotal_minor),0)::bigint,
      coalesce(sum(l.line_tax_minor),0)::bigint
    into subtotal,tax_total from public.sales_document_lines l
    where l.sales_document_id=invoice.id and l.organization_id=target_organization_id;
    total:=invoice.total_minor;
    if subtotal<=0 or total<>subtotal+tax_total then
      raise exception 'Invoice totals do not reconcile with its lines; accounting posting blocked' using errcode='23514';
    end if;
    select m.account_id into revenue_id from public.accounting_account_mappings m
    where m.organization_id=target_organization_id and m.mapping_key='sales_revenue';
    if revenue_id is null then
      update public.accounting_source_postings set status='pending_configuration',
        last_attempt_at=now(),updated_at=now() where id=posting.id;
      return null;
    end if;
    if tax_total>0 then
      select m.account_id into tax_id from public.accounting_account_mappings m
      where m.organization_id=target_organization_id and m.mapping_key='output_tax';
      if tax_id is null then
        update public.accounting_source_postings set status='pending_configuration',
          last_attempt_at=now(),updated_at=now() where id=posting.id;
        return null;
      end if;
    end if;
    lines:=jsonb_build_array(
      jsonb_build_object('account_id',receivable_id,'side','debit','amount_minor',total,'memo','Créance client')
    )||jsonb_build_array(
      jsonb_build_object('account_id',revenue_id,'side','credit','amount_minor',subtotal,'memo','Produit de vente')
    );
    if tax_total>0 then
      lines:=lines||jsonb_build_array(
        jsonb_build_object('account_id',tax_id,'side','credit','amount_minor',tax_total,'memo','Taxe collectée')
      );
    end if;
    posting_date:=invoice.issue_date;
    currency_code:=invoice.currency;
    description_text:='Facture client '||invoice.document_number;
  else
    select * into payment from public.sales_payments p
    where p.id=target_source_id and p.organization_id=target_organization_id;
    if not found then
      raise exception 'Sales payment source not found in this organization' using errcode='23503';
    end if;
    method_key:=case payment.method
      when 'cash' then 'cash'
      when 'bank_transfer' then 'bank'
      when 'mobile_money' then 'mobile_money'
      when 'card' then 'card_clearing'
      else null end;
    if method_key is null then
      update public.accounting_source_postings set status='pending_configuration',
        last_attempt_at=now(),updated_at=now() where id=posting.id;
      return null;
    end if;
    select m.account_id into treasury_id from public.accounting_account_mappings m
    where m.organization_id=target_organization_id and m.mapping_key=method_key;
    if treasury_id is null then
      update public.accounting_source_postings set status='pending_configuration',
        last_attempt_at=now(),updated_at=now() where id=posting.id;
      return null;
    end if;
    lines:=jsonb_build_array(
      jsonb_build_object('account_id',treasury_id,'side','debit','amount_minor',payment.amount_minor,'memo','Encaissement client')
    )||jsonb_build_array(
      jsonb_build_object('account_id',receivable_id,'side','credit','amount_minor',payment.amount_minor,'memo','Règlement de créance client')
    );
    posting_date:=payment.payment_date;
    currency_code:=payment.currency;
    description_text:='Encaissement facture client';
  end if;

  new_journal_id:=public.post_accounting_journal(
    target_organization_id,posting_date,currency_code,description_text,lines,
    'pactora:'||target_source_type||':'||target_source_id::text,
    target_source_type,target_source_id
  );
  update public.accounting_source_postings set status='posted',journal_id=new_journal_id,
    last_attempt_at=now(),updated_at=now() where id=posting.id;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'accounting.source_posted','accounting_source_posting',posting.id,
    jsonb_build_object('source_type',target_source_type,'source_id',target_source_id,'journal_id',new_journal_id));
  return new_journal_id;
end;
$$;
revoke all on function public.process_accounting_source_posting(uuid,text,uuid) from public,anon;
grant execute on function public.process_accounting_source_posting(uuid,text,uuid) to authenticated;

create or replace function public.enqueue_accounting_source_posting()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
declare source_kind text; source_uuid uuid; org_uuid uuid;
begin
  if tg_table_name='sales_documents' then
    if new.document_type<>'invoice' or new.status not in ('sent','accepted','partially_paid','paid','overdue') then
      return new;
    end if;
    source_kind:='sales_invoice'; source_uuid:=new.id; org_uuid:=new.organization_id;
  else
    source_kind:='sales_payment'; source_uuid:=new.id; org_uuid:=new.organization_id;
  end if;
  insert into public.accounting_source_postings(organization_id,source_type,source_id)
  values(org_uuid,source_kind,source_uuid)
  on conflict(organization_id,source_type,source_id) do nothing;
  if public.can_manage_org(org_uuid) then
    perform public.process_accounting_source_posting(org_uuid,source_kind,source_uuid);
  end if;
  return new;
end;
$$;
revoke all on function public.enqueue_accounting_source_posting() from public,anon,authenticated;
create trigger sales_documents_enqueue_accounting_posting
after update of status on public.sales_documents
for each row when(new.status in ('sent','accepted','partially_paid','paid','overdue'))
execute function public.enqueue_accounting_source_posting();
create trigger sales_payments_enqueue_accounting_posting
after insert on public.sales_payments
for each row execute function public.enqueue_accounting_source_posting();

create or replace function public.process_pending_accounting_postings(
  target_organization_id uuid,target_limit integer default 100
) returns integer language plpgsql security definer set search_path=pg_catalog,public as $$
declare item record; processed integer:=0;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required to process pending accounting postings' using errcode='42501';
  end if;
  if target_limit is null or target_limit<1 or target_limit>500 then
    raise exception 'Batch size must be between 1 and 500' using errcode='22023';
  end if;
  for item in
    select source_type,source_id from public.accounting_source_postings
    where organization_id=target_organization_id and status='pending_configuration'
    order by created_at limit target_limit
  loop
    if public.process_accounting_source_posting(target_organization_id,item.source_type,item.source_id) is not null then
      processed:=processed+1;
    end if;
  end loop;
  return processed;
end;
$$;
revoke all on function public.process_pending_accounting_postings(uuid,integer) from public,anon;
grant execute on function public.process_pending_accounting_postings(uuid,integer) to authenticated;

create or replace function public.touch_accounting_mapping_updated_at()
returns trigger language plpgsql set search_path=pg_catalog,public as $$
begin new.updated_at:=now(); return new; end;
$$;
revoke all on function public.touch_accounting_mapping_updated_at() from public,anon,authenticated;
create trigger accounting_account_mappings_touch_updated_at
before update on public.accounting_account_mappings
for each row execute function public.touch_accounting_mapping_updated_at();
create trigger accounting_source_postings_touch_updated_at
before update on public.accounting_source_postings
for each row execute function public.touch_accounting_mapping_updated_at();

comment on table public.accounting_account_mappings is
  'Organization-specific mapping from commercial events and payment methods to SYSCOHADA ledger accounts.';
comment on table public.accounting_source_postings is
  'Idempotent bridge between commercial source documents and immutable posted accounting journals.';
