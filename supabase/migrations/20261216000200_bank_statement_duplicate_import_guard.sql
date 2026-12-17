-- Prevent accidental re-import of the exact same statement file for an account.
-- Voided sessions are excluded so a corrected/replacement workflow remains possible.
create unique index bank_reconciliation_active_file_checksum_unique
  on public.bank_reconciliation_sessions (account_id, file_checksum_sha256)
  where status in ('open', 'finalized');
