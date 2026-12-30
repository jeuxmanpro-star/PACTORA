-- A refund resolution must carry a positive approved amount before receipts can be posted.
alter table public.purchase_order_supplier_claims
  add constraint supplier_claim_refund_amount
  check (
    resolution_code <> 'refund_received'
    or (requested_amount_minor is not null and requested_amount_minor > 0)
  );
