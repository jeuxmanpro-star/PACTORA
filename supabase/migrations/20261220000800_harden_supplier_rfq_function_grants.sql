-- Supplier RFQ state transitions are authenticated organization-manager RPCs only.
revoke all on function public.issue_supplier_rfq(uuid,uuid) from public, anon;
grant execute on function public.issue_supplier_rfq(uuid,uuid) to authenticated;
revoke all on function public.award_supplier_rfq_quote(uuid,uuid,uuid,date,date,text) from public, anon;
grant execute on function public.award_supplier_rfq_quote(uuid,uuid,uuid,date,date,text) to authenticated;
