-- Curated starter catalog for bank and mobile-money reconciliation.
-- Patterns are suggestions, not certified operator formats. They never post money.
create table public.cash_reconciliation_rule_presets (
  preset_key text primary key check (preset_key ~ '^[a-z0-9-]{3,80}$'),
  provider_code text not null,
  provider_name text not null,
  region text not null default 'Afrique de l’Ouest',
  display_name text not null,
  description text not null,
  match_field text not null check (match_field in ('description','reference','either')),
  match_operator text not null check (match_operator in ('contains','starts_with','ends_with','exact')),
  match_value text not null check (length(trim(match_value)) between 2 and 120),
  direction text not null check (direction in ('any','in','out')),
  suggested_category text not null check (suggested_category in (
    'bank_fee','interest','bank_transfer','subscription','payroll','tax','customer_receipt',
    'supplier_payment','mobile_money','cash_withdrawal','other'
  )),
  currency text check (currency is null or currency ~ '^[A-Z]{3}$'),
  priority integer not null default 50 check (priority between 0 and 1000),
  sort_order integer not null default 100
);
alter table public.cash_reconciliation_rule_presets enable row level security;
create policy cash_reconciliation_rule_presets_read on public.cash_reconciliation_rule_presets
  for select to authenticated using (true);
revoke insert,update,delete on public.cash_reconciliation_rule_presets from anon,authenticated;
grant select on public.cash_reconciliation_rule_presets to authenticated;

insert into public.cash_reconciliation_rule_presets
(preset_key,provider_code,provider_name,region,display_name,description,match_field,match_operator,match_value,direction,suggested_category,priority,sort_order)
values
('provider-wave','wave','Wave / Wave Business','UEMOA','Transactions Wave','Repère les libellés qui mentionnent explicitement Wave. Les exports Wave peuvent aussi utiliser des libellés génériques : cette règle ne les devine pas.','either','contains','Wave','any','mobile_money',20,10),
('provider-orange-money','orange-money','Orange Money','UEMOA','Transactions Orange Money','Repère les opérations dont le libellé mentionne explicitement Orange Money.','either','contains','Orange Money','any','mobile_money',20,20),
('provider-mtn-momo','mtn-momo','MTN MoMo','Afrique de l’Ouest','Transactions MTN MoMo','Repère les opérations dont le libellé mentionne explicitement MTN MoMo.','either','contains','MTN MoMo','any','mobile_money',20,30),
('provider-moov-money','moov-money','Moov Money','UEMOA','Transactions Moov Money','Repère les opérations dont le libellé mentionne explicitement Moov Money.','either','contains','Moov','any','mobile_money',20,40),
('cash-in','mobile-money','Mobile Money','UEMOA','Dépôt / Cash-in','Classe les dépôts et cash-in identifiables comme entrées. À confirmer selon le vocabulaire de votre opérateur.','description','contains','Cash-in','in','other',35,50),
('cash-out','mobile-money','Mobile Money','UEMOA','Retrait / Cash-out','Classe les retraits et cash-out identifiables comme sorties.','description','contains','Cash-out','out','cash_withdrawal',35,60),
('airtime-purchase','mobile-money','Mobile Money','UEMOA','Achat de crédit téléphonique','Repère les achats de crédit téléphonique (libellé observé dans les exemples synthétiques StatementFlow).','description','contains','Airtime purchase','out','other',45,70),
('merchant-payment','mobile-money','Mobile Money','UEMOA','Paiement marchand','Repère les paiements chez un commerçant.','description','contains','Merchant payment','out','supplier_payment',40,80),
('p2p-received','mobile-money','Mobile Money','UEMOA','Transfert reçu entre personnes','Repère les libellés P2P reçus ; confirmez qu’il s’agit bien d’un encaissement client avant toute écriture.','description','contains','P2P received','in','customer_receipt',45,90),
('transfer-to','bank-transfer','Banque / Mobile Money','UEMOA','Virement envoyé','Repère les libellés « Transfer to ».','description','starts_with','Transfer to','out','bank_transfer',40,100),
('bank-transfer','bank-transfer','Banque','UEMOA','Virement bancaire','Repère les opérations qui mentionnent un virement bancaire.','description','contains','Bank transfer','any','bank_transfer',40,110),
('bill-payment','payments','Banque / Mobile Money','UEMOA','Paiement de facture','Repère les paiements de factures et services.','description','contains','Bill payment','out','supplier_payment',45,120),
('bank-commission','bank-fees','Banque','UEMOA','Commission bancaire','Repère les commissions explicitement libellées.','description','contains','Commission','out','bank_fee',30,130),
('bank-fees','bank-fees','Banque','UEMOA','Frais bancaires','Repère les frais explicitement libellés.','description','contains','Frais','out','bank_fee',30,140),
('bank-agios','bank-fees','Banque','UEMOA','Agios et intérêts débiteurs','Repère les agios et intérêts débiteurs.','description','contains','Agios','out','interest',30,150),
('salary-payment','payroll','Banque','UEMOA','Paiement des salaires','Repère les libellés de salaire.','description','contains','Salaire','out','payroll',50,160),
('tax-payment','tax','Banque','UEMOA','Paiement des impôts et taxes','Repère les paiements d’impôts et taxes.','description','contains','Impôt','out','tax',50,170)
on conflict (preset_key) do update set
 provider_code=excluded.provider_code,provider_name=excluded.provider_name,region=excluded.region,
 display_name=excluded.display_name,description=excluded.description,match_field=excluded.match_field,
 match_operator=excluded.match_operator,match_value=excluded.match_value,direction=excluded.direction,
 suggested_category=excluded.suggested_category,currency=excluded.currency,priority=excluded.priority,sort_order=excluded.sort_order;

create or replace function public.apply_cash_reconciliation_rule_preset(
  target_organization_id uuid,
  target_preset_key text,
  target_account_id uuid default null
) returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare preset public.cash_reconciliation_rule_presets%rowtype;
declare inserted_count integer := 0;
declare generated_name text;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  select * into preset from public.cash_reconciliation_rule_presets where preset_key=target_preset_key;
  if not found then raise exception 'Preset not found' using errcode='P0002'; end if;
  if target_account_id is not null and not exists (
    select 1 from public.cash_accounts a where a.id=target_account_id and a.organization_id=target_organization_id
  ) then raise exception 'Account does not belong to this organization' using errcode='23503'; end if;

  generated_name := '['||preset.provider_name||'] '||preset.display_name;
  insert into public.cash_reconciliation_rules(
    organization_id,account_id,name,description,direction,match_field,match_operator,match_value,
    min_amount_minor,max_amount_minor,currency,suggested_category,priority,enabled,created_by
  )
  values(
    target_organization_id,target_account_id,generated_name,
    preset.description||' Modèle de départ : vérifiez les libellés réels de votre relevé avant de conserver cette règle.',
    preset.direction,preset.match_field,preset.match_operator,preset.match_value,
    null,null,preset.currency,preset.suggested_category,preset.priority,true,auth.uid()
  )
  on conflict do nothing;
  get diagnostics inserted_count = row_count;

  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_preset_applied','cash_reconciliation_rule',null,
    jsonb_build_object('preset_key',preset.preset_key,'provider',preset.provider_code,'inserted',inserted_count,'account_id',target_account_id));
  return inserted_count;
end;
$$;
revoke all on function public.apply_cash_reconciliation_rule_preset(uuid,text,uuid) from public,anon;
grant execute on function public.apply_cash_reconciliation_rule_preset(uuid,text,uuid) to authenticated;
