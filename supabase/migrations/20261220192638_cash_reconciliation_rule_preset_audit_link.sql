-- Keep the audit trail linked to the created (or already-existing) organization rule.
create or replace function public.apply_cash_reconciliation_rule_preset(
  target_organization_id uuid,
  target_preset_key text,
  target_account_id uuid default null
) returns integer
language plpgsql security definer set search_path=pg_catalog,public as $$
declare preset public.cash_reconciliation_rule_presets%rowtype;
declare inserted_count integer := 0;
declare generated_name text;
declare resulting_rule_id uuid;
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
  on conflict do nothing
  returning id into resulting_rule_id;
  get diagnostics inserted_count = row_count;

  if resulting_rule_id is null then
    select id into resulting_rule_id from public.cash_reconciliation_rules
    where organization_id=target_organization_id and lower(name)=lower(generated_name)
    limit 1;
  end if;
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'treasury.reconciliation_preset_applied','cash_reconciliation_rule',resulting_rule_id,
    jsonb_build_object('preset_key',preset.preset_key,'provider',preset.provider_code,'inserted',inserted_count,'account_id',target_account_id));
  return inserted_count;
end;
$$;
revoke all on function public.apply_cash_reconciliation_rule_preset(uuid,text,uuid) from public,anon;
grant execute on function public.apply_cash_reconciliation_rule_preset(uuid,text,uuid) to authenticated;
