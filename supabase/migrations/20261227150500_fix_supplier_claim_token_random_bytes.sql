-- Existing databases may already have applied the original supplier-claim migration.
-- Reinstall the function with pgcrypto's actual extension schema-qualified generator.
create or replace function public.create_purchase_order_supplier_claim_link(
  target_organization_id uuid,target_claim_id uuid,target_valid_days integer default 14
) returns text language plpgsql security definer set search_path=pg_catalog,public as $$
declare claim_row public.purchase_order_supplier_claims%rowtype; raw_token text; token_id uuid;
begin
  if auth.uid() is null or not public.can_manage_org(target_organization_id) then
    raise exception 'Manager role required' using errcode='42501';
  end if;
  if target_valid_days is null or target_valid_days not between 1 and 30 then
    raise exception 'Validity must be between 1 and 30 days' using errcode='22023';
  end if;
  select * into claim_row from public.purchase_order_supplier_claims
    where id=target_claim_id and organization_id=target_organization_id for update;
  if not found or claim_row.status not in ('open','under_review','response_received','awaiting_supplier') then
    raise exception 'Claim is not available for supplier response' using errcode='23514';
  end if;
  update public.purchase_order_supplier_claim_portal_tokens set revoked_at=now()
    where claim_id=claim_row.id and organization_id=target_organization_id and revoked_at is null;
  raw_token:=encode(extensions.gen_random_bytes(32),'hex');
  insert into public.purchase_order_supplier_claim_portal_tokens(
    organization_id,claim_id,token_hash,expires_at,max_accesses,created_by
  ) values(target_organization_id,claim_row.id,encode(public.digest(raw_token,'sha256'),'hex'),
    now()+make_interval(days=>target_valid_days),50,auth.uid()) returning id into token_id;
  update public.purchase_order_supplier_claims set status='awaiting_supplier',updated_at=now()
    where id=claim_row.id;
  insert into public.purchase_order_supplier_claim_events(
    organization_id,claim_id,event_type,from_status,to_status,actor_kind,actor_user_id,metadata
  ) values(target_organization_id,claim_row.id,'portal_link_created',claim_row.status,'awaiting_supplier',
    'organization',auth.uid(),jsonb_build_object('valid_days',target_valid_days,'max_accesses',50));
  insert into public.audit_logs(organization_id,actor_user_id,action,entity_type,entity_id,metadata)
  values(target_organization_id,auth.uid(),'procurement.supplier_claim_link_created',
    'purchase_order_supplier_claim',claim_row.id,jsonb_build_object('valid_days',target_valid_days));
  return raw_token;
end;
$$;

revoke all on function public.create_purchase_order_supplier_claim_link(uuid,uuid,integer) from public,anon;
grant execute on function public.create_purchase_order_supplier_claim_link(uuid,uuid,integer) to authenticated;
