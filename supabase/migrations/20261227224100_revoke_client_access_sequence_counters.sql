-- Internal numbering counters are only accessed by trusted SECURITY DEFINER
-- routines. RLS with no policies already denies row access; remove inherited
-- API-role table grants as an additional least-privilege boundary.
revoke all on table
  public.contract_sequences,
  public.expense_sequences,
  public.payment_receipt_sequences,
  public.sales_document_sequences
from public, anon, authenticated;
