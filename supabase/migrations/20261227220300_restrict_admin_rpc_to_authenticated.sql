-- Administrative organization RPCs must not be exposed to unauthenticated PostgREST clients.
-- Preserve their signed-in API surface while removing the default PUBLIC grant.
revoke all on function public.create_organization_api_key(uuid,text,text,text,text[],timestamptz) from public, anon;
grant execute on function public.create_organization_api_key(uuid,text,text,text,text[],timestamptz) to authenticated;

revoke all on function public.list_organization_api_keys(uuid) from public, anon;
grant execute on function public.list_organization_api_keys(uuid) to authenticated;

revoke all on function public.revoke_organization_api_key(uuid,uuid) from public, anon;
grant execute on function public.revoke_organization_api_key(uuid,uuid) to authenticated;

revoke all on function public.create_purchase_order_supplier_portal_link(uuid,uuid,integer) from public, anon;
grant execute on function public.create_purchase_order_supplier_portal_link(uuid,uuid,integer) to authenticated;

revoke all on function public.revoke_purchase_order_supplier_portal_links(uuid,uuid) from public, anon;
grant execute on function public.revoke_purchase_order_supplier_portal_links(uuid,uuid) to authenticated;

revoke all on function public.create_signature_envelope(uuid,uuid,uuid,text,text,timestamptz,text,jsonb) from public, anon;
grant execute on function public.create_signature_envelope(uuid,uuid,uuid,text,text,timestamptz,text,jsonb) to authenticated;

revoke all on function public.revoke_signature_envelope(uuid,uuid) from public, anon;
grant execute on function public.revoke_signature_envelope(uuid,uuid) to authenticated;

revoke all on function public.send_signature_envelope(uuid,uuid) from public, anon;
grant execute on function public.send_signature_envelope(uuid,uuid) to authenticated;
