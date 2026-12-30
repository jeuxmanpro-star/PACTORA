-- Extend the accounting bridge to approved supplier expenses and outgoing payments.
-- Expense tax remains part of expense cost until deductibility is explicitly recorded.

alter table public.accounting_account_mappings
  drop constraint if exists accounting_account_mappings_mapping_key_check;
alter table public.accounting_account_mappings
  add constraint accounting_account_mappings_mapping_key_check check (mapping_key in (
    'customer_receivable','sales_revenue','output_tax','cash','bank','mobile_money','card_clearing',
    'cheque_clearing','other_treasury','supplier_payable','expense_cost'
  ));

alter table public.accounting_source_postings
  drop constraint if exists accounting_source_postings_source_type_check;
alter table public.accounting_source_postings
  add constraint accounting_source_postings_source_type_check check (source_type in (
    'sales_invoice','sales_payment','sales_credit_note','sales_refund','supplier_expense','expense_payment'
  ));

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
    when 'cheque_clearing' then 5
    when 'other_treasury' then 5
    when 'supplier_payable' then 4
    when 'expense_cost' then 6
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
    when 'cheque_clearing' then 'asset'
    when 'other_treasury' then 'asset'
    when 'supplier_payable' then 'liability'
    when 'expense_cost' then 'expense'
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


create or replace function public.process_accounting_source_posting(
  target_organization_id uuid,target_source_type text,target_source_id uuid
) returns uuid language plpgsql security definer set search_path=pg_catalog,public as $$
declare
  posting public.accounting_source_postings%rowtype;
  invoice public.sales_documents%rowtype;
  payment public.sales_payments%rowtype;
  refund public.sales_refunds%rowtype;
  expense_row public.expenses%rowtype;
  expense_payment public.expense_payments%rowtype;
  receivable_id uuid; revenue_id uuid; tax_id uuid; treasury_id uuid;
  expense_cost_id uuid; supplier_payable_id uuid;
  subtotal bigint; tax_total bigint; total bigint; posting_date date;
  currency_code varchar(3); description_text text; method_key text;
  lines jsonb; new_journal_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required to process accounting source postings' using errcode='42501';
  end if;
  if target_source_type not in ('sales_invoice','sales_payment','sales_credit_note','sales_refund','supplier_expense','expense_payment') then
    raise exception 'Unsupported accounting source type' using errcode='22023';
  end if;
  insert into public.accounting_source_postings(organization_id,source_type,source_id)
  values(target_organization_id,target_source_type,target_source_id)
  on conflict(organization_id,source_type,source_id) do nothing;
  select * into posting from public.accounting_source_postings
  where organization_id=target_organization_id and source_type=target_source_type
    and source_id=target_source_id for update;
  if posting.status='posted' then return posting.journal_id; end if;

  if target_source_type in ('sales_invoice','sales_payment','sales_credit_note','sales_refund') then
    select m.account_id into receivable_id from public.accounting_account_mappings m
    where m.organization_id=target_organization_id and m.mapping_key='customer_receivable';
    if receivable_id is null then
      update public.accounting_source_postings set status='pending_configuration',
        last_attempt_at=now(),updated_at=now() where id=posting.id;
      return null;
    end if;
  end if;

  if target_source_type in ('sales_invoice','sales_credit_note') then
    select * into invoice from public.sales_documents d
    where d.id=target_source_id and d.organization_id=target_organization_id
      and d.document_type=case when target_source_type='sales_invoice' then 'invoice' else 'credit_note' end
      and (
        (target_source_type='sales_invoice' and d.status in ('sent','accepted','partially_paid','paid','overdue'))
        or (target_source_type='sales_credit_note' and d.status='sent')
      );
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
    if subtotal<=0 or total<>subtotal+tax_total or invoice.subtotal_minor<>subtotal or invoice.tax_minor<>tax_total then
      raise exception 'Document totals do not reconcile with its lines; accounting posting blocked' using errcode='23514';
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

    if target_source_type='sales_invoice' then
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
      description_text:='Facture client '||invoice.document_number;
    else
      -- Issued credit note: reverse revenue and output tax, credit customer receivable.
      lines:=jsonb_build_array(
        jsonb_build_object('account_id',revenue_id,'side','debit','amount_minor',subtotal,'memo','Avoir — produit de vente')
      );
      if tax_total>0 then
        lines:=lines||jsonb_build_array(
          jsonb_build_object('account_id',tax_id,'side','debit','amount_minor',tax_total,'memo','Avoir — taxe collectée')
        );
      end if;
      lines:=lines||jsonb_build_array(
        jsonb_build_object('account_id',receivable_id,'side','credit','amount_minor',total,'memo','Avoir — avoir client')
      );
      description_text:='Avoir client '||invoice.document_number;
    end if;
    posting_date:=invoice.issue_date;
    currency_code:=invoice.currency;
  elsif target_source_type='sales_payment' then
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
      when 'cheque' then 'cheque_clearing'
      when 'other' then 'other_treasury'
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
  elsif target_source_type='sales_refund' then
    select * into refund from public.sales_refunds r
    where r.id=target_source_id and r.organization_id=target_organization_id;
    if not found then
      raise exception 'Sales refund source not found in this organization' using errcode='23503';
    end if;
    method_key:=case refund.method
      when 'cash' then 'cash'
      when 'bank_transfer' then 'bank'
      when 'mobile_money' then 'mobile_money'
      when 'card' then 'card_clearing'
      when 'cheque' then 'cheque_clearing'
      when 'other' then 'other_treasury'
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
    -- Refund pays cash out and restores the invoice receivable (reverses part of the receipt).
    lines:=jsonb_build_array(
      jsonb_build_object('account_id',receivable_id,'side','debit','amount_minor',refund.amount_minor,'memo','Remboursement — créance réouverte')
    )||jsonb_build_array(
      jsonb_build_object('account_id',treasury_id,'side','credit','amount_minor',refund.amount_minor,'memo','Remboursement — sortie de trésorerie')
    );
    posting_date:=refund.refund_date;
    currency_code:=refund.currency;
    description_text:='Remboursement client';
  elsif target_source_type='supplier_expense' then
    select * into expense_row from public.expenses e
    where e.id=target_source_id and e.organization_id=target_organization_id
      and e.status in ('approved','partially_paid','paid');
    if not found then
      update public.accounting_source_postings set status='pending_configuration',
        last_attempt_at=now(),updated_at=now() where id=posting.id;
      return null;
    end if;
    select coalesce(sum(l.line_subtotal_minor),0)::bigint,
      coalesce(sum(l.line_tax_minor),0)::bigint
    into subtotal,tax_total from public.expense_lines l
    where l.expense_id=expense_row.id and l.organization_id=target_organization_id;
    total:=expense_row.total_minor;
    if subtotal<=0 or total<>subtotal+tax_total
      or expense_row.subtotal_minor<>subtotal or expense_row.tax_minor<>tax_total then
      raise exception 'Expense totals do not reconcile with its lines; accounting posting blocked' using errcode='23514';
    end if;
    select m.account_id into expense_cost_id from public.accounting_account_mappings m
    where m.organization_id=target_organization_id and m.mapping_key='expense_cost';
    select m.account_id into supplier_payable_id from public.accounting_account_mappings m
    where m.organization_id=target_organization_id and m.mapping_key='supplier_payable';
    if expense_cost_id is null or supplier_payable_id is null then
      update public.accounting_source_postings set status='pending_configuration',
        last_attempt_at=now(),updated_at=now() where id=posting.id;
      return null;
    end if;
    -- Expense tax remains included in expense cost until the source captures
    -- an explicit deductible/non-deductible tax classification.
    lines:=jsonb_build_array(
      jsonb_build_object('account_id',expense_cost_id,'side','debit','amount_minor',total,'memo','Charge fournisseur TTC')
    )||jsonb_build_array(
      jsonb_build_object('account_id',supplier_payable_id,'side','credit','amount_minor',total,'memo','Dette fournisseur')
    );
    posting_date:=expense_row.issue_date;
    currency_code:=expense_row.currency;
    description_text:='Dépense fournisseur '||expense_row.expense_number;
  else
    select * into expense_payment from public.expense_payments p
    where p.id=target_source_id and p.organization_id=target_organization_id;
    if not found then
      raise exception 'Expense payment source not found in this organization' using errcode='23503';
    end if;
    select e.* into expense_row from public.expenses e
    where e.id=expense_payment.expense_id and e.organization_id=target_organization_id;
    if not found then
      raise exception 'Expense payment parent not found in this organization' using errcode='23503';
    end if;
    select m.account_id into supplier_payable_id from public.accounting_account_mappings m
    where m.organization_id=target_organization_id and m.mapping_key='supplier_payable';
    method_key:=case expense_payment.method
      when 'cash' then 'cash'
      when 'bank_transfer' then 'bank'
      when 'mobile_money' then 'mobile_money'
      when 'card' then 'card_clearing'
      when 'cheque' then 'cheque_clearing'
      when 'other' then 'other_treasury'
      else null end;
    if supplier_payable_id is null or method_key is null then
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
      jsonb_build_object('account_id',supplier_payable_id,'side','debit','amount_minor',expense_payment.amount_minor,'memo','Règlement dette fournisseur')
    )||jsonb_build_array(
      jsonb_build_object('account_id',treasury_id,'side','credit','amount_minor',expense_payment.amount_minor,'memo','Décaissement fournisseur')
    );
    posting_date:=expense_payment.payment_date;
    currency_code:=expense_payment.currency;
    description_text:='Règlement fournisseur '||expense_row.expense_number;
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
    if new.document_type='invoice' and new.status in ('sent','accepted','partially_paid','paid','overdue') then
      source_kind:='sales_invoice';
    elsif new.document_type='credit_note' and new.status='sent' then
      source_kind:='sales_credit_note';
    else
      return new;
    end if;
    source_uuid:=new.id; org_uuid:=new.organization_id;
  elsif tg_table_name='sales_payments' then
    source_kind:='sales_payment'; source_uuid:=new.id; org_uuid:=new.organization_id;
  elsif tg_table_name='sales_refunds' then
    source_kind:='sales_refund'; source_uuid:=new.id; org_uuid:=new.organization_id;
  elsif tg_table_name='expenses' then
    if new.status not in ('approved','partially_paid','paid') then return new; end if;
    source_kind:='supplier_expense'; source_uuid:=new.id; org_uuid:=new.organization_id;
  elsif tg_table_name='expense_payments' then
    source_kind:='expense_payment'; source_uuid:=new.id; org_uuid:=new.organization_id;
  else
    return new;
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


drop trigger if exists expenses_enqueue_accounting_posting on public.expenses;
create trigger expenses_enqueue_accounting_posting
after update of status on public.expenses
for each row when(new.status in ('approved','partially_paid','paid'))
execute function public.enqueue_accounting_source_posting();

drop trigger if exists expense_payments_enqueue_accounting_posting on public.expense_payments;
create trigger expense_payments_enqueue_accounting_posting
after insert on public.expense_payments
for each row execute function public.enqueue_accounting_source_posting();

create or replace function public.guard_posted_expense_void()
returns trigger language plpgsql security definer set search_path=pg_catalog,public as $$
begin
  if old.status is distinct from 'void' and new.status='void'
    and exists(
      select 1 from public.accounting_journals j
      where j.organization_id=old.organization_id
        and j.source_type='supplier_expense'
        and j.source_id=old.id
        and j.status='posted'
    ) then
    raise exception 'A posted supplier expense must be reversed before it can be voided' using errcode='23514';
  end if;
  return new;
end;
$$;
revoke all on function public.guard_posted_expense_void() from public,anon,authenticated;
drop trigger if exists expenses_guard_posted_expense_void on public.expenses;
create trigger expenses_guard_posted_expense_void
before update of status on public.expenses
for each row execute function public.guard_posted_expense_void();

comment on table public.accounting_account_mappings is
  'Organization-specific mapping from sales, supplier expenses and payment methods to SYSCOHADA ledger accounts.';
