# Treasury domain — cash accounts and attributed movements

## Purpose

The treasury domain answers a different question from the commercial and expense registers: where did cash actually move, and which cash or bank account did it affect?

PACTORA does not create a second generic cash ledger. It attributes existing immutable financial events to named organization accounts and derives balances from those source records.

## Account model

An organization can create separate accounts for:
- physical cash desks;
- bank accounts;
- Mobile Money wallets;
- card-clearing accounts;
- other explicitly named cash-equivalent accounts.

Every account has one ISO 4217 currency, an explicit opening balance and an opening-balance date. Opening balances are signed integer minor units. Account identity and opening balance are immutable after creation. An account can be archived but never deleted or reactivated; archived accounts remain visible in historical reporting and cannot receive new movements.

## Source-of-truth ledgers

Account attribution is optional on historical and existing ledger rows:
- `sales_payments.account_id`: incoming customer cash;
- `sales_refunds.account_id`: cash refunded to customers;
- `expense_payments.account_id`: cash paid to suppliers or for expenses.

A null account means the financial event is recorded but has not been attributed to a cash account. Such rows are excluded from per-account balances until reconciled. Authorized managers can now create an immutable row in `cash_movement_attributions`; the source ledger row is never updated.

The source payment/refund/expense-payment records remain the source of truth. `cash_movement_attributions` stores only the historical account assignment (source type, source ID, account, currency, date and actor), not a duplicate amount or financial event. The balance and activity views join the original source row to that assignment, so attribution cannot create a second receipt or expense.

## Internal transfers

`cash_transfers` is a separate append-only ledger because moving funds between two accounts is not a customer receipt or supplier expense. Each transfer is one atomic record with source account, destination account, amount, currency and date. Both accounts must be active, belong to the same organization, share the same currency and have an opening date no later than the transfer date.

The transfer RPC locks both account rows in deterministic UUID order to prevent reciprocal-transfer deadlocks. The transfer decreases the source balance and increases the destination balance by the same amount. The RPC checks the source account's derived available balance as of the transfer date while holding both account locks, so an internal transfer cannot create an overdraft or consume a future-dated receipt. It has no effect on the organization's aggregate cash position.

## Balance calculation

For each account:

`balance = opening balance + attributed receipts - attributed refunds - attributed expense payments - outgoing transfers + incoming transfers`

The account balance view is an **as-of-today** position: only movements dated on or before the database's current date contribute to the displayed balance. Future-dated receipts remain visible in the movement journal with their value date, but do not increase cash currently available. Outflow and transfer guards independently evaluate availability as of the movement/transfer date.

All calculations use exact integer/numeric arithmetic. Currency is never mixed. Balances are derived at query time and are not stored as mutable account totals.

## Authorization and audit

- Only active organization managers (owner, admin or manager) can create/archive accounts, attribute movements, transfer funds or view treasury accounts and balances.
- Account and transfer tables have RLS enabled and no direct client write grants.
- Creation, archive, transfer and historical attribution operations are audited.
- Historical attribution is manager-only, organization/currency/date checked, unique per source movement and append-only; source rows are not modified.
- Account identity/opening balance and transfer records are immutable.
- Composite foreign keys enforce organization and currency consistency.
- Existing unattributed rows remain valid and are not automatically assigned.

## Current implementation boundary

The treasury migrations add account creation, archiving, immutable internal transfers, optional account attribution on the three existing financial ledgers, an account-aware expense-payment RPC, immutable historical movement attribution and manager-only derived balance/activity views.

The current workspace interface now supports account creation and archival, opening-balance capture, account balance and activity views, historical movement attribution, and internal transfer entry. These workflows are server-authorized and backed by immutable database records. Browser-level end-to-end validation and responsive-device QA remain outstanding.

This is the treasury foundation, not yet a full bank reconciliation product. The following remain separate work:
- bank statement import and transaction matching against the reconciled source movements;
- reconciliation sessions, statement balances and controlled adjustments;
- cash-flow forecasting, which must distinguish forecasts from posted movements;
- provider synchronization for banks and Mobile Money;
- end-to-end browser testing of the complete historical attribution workflow and its mobile presentation.

PACTORA must never infer a bank balance from invoices, expense commitments or payment methods. Only posted, attributed movements and an explicit opening balance contribute to an account balance.


## Source traceability in the activity journal

The treasury activity view exposes the originating source ID for each movement. The workspace uses that source ID to link customer receipts and refunds to their sales invoice, and expense payments to their expense record. Internal transfers remain identified as transfers and are not presented as invoices or expenses. These links are navigation only: they do not create, edit or duplicate financial records.

## Bank reconciliation — implementation specification

### Product boundary

Bank reconciliation compares a statement supplied by the organization with movements already recorded in PACTORA. It is not a bank connection, a new accounting ledger, or a mechanism for silently changing balances. The first delivery should support a manager-controlled CSV import and matching workflow. Direct bank APIs and automatic synchronization are explicitly out of scope until a provider, authorization model and operational requirements are selected.

The database foundation now exists for statement-import sessions, immutable statement lines, one-to-one match records, manager-only RPCs and lifecycle auditing. The end-user import/matching interface and browser-level validation are not yet implemented. This section remains the product contract for the complete workflow.

### Import and preview

- Accept CSV files only in the first iteration. Do not accept arbitrary spreadsheets, PDFs or executable content.
- Parse the file in a preview step before any database write. Enforce a conservative file-size and row-count limit in both browser and server code.
- Support an explicitly selected delimiter when automatic detection is ambiguous; normalize a documented set of header aliases for booking date, description, reference, debit, credit, amount and currency.
- Require the user to map columns when the source format is not recognized. Never guess silently which column is debit or credit.
- Parse dates strictly and amounts as exact decimal strings converted to integer minor units using the selected currency's fraction digits. Reject ambiguous locale formats, invalid dates, non-finite values, unsupported currencies and rows with both debit and credit populated.
- Preserve the original signed statement amount, date, description and reference. Keep the original file name and a cryptographic file checksum as import metadata; do not store sensitive bank credentials.
- Show row-level validation errors and duplicate candidates before import. A duplicate candidate must not be silently discarded: identical statements can legitimately be re-imported for review.
- Do not persist an import until the manager confirms the preview and the target bank account, currency, statement period and opening/closing balances have been validated.

### Data model and integrity

The implementation should add a separate, append-only statement domain rather than inserting imported rows into sales_payments, sales_refunds, expense_payments or cash_transfers.

A reconciliation session should identify organization, bank account, statement period, statement opening/closing balances, currency, import checksum, actor and lifecycle status. Statement lines should belong to one session and retain their bank-provided date, signed amount in minor units, currency, description, reference and stable row ordinal. Use unique constraints and foreign keys to prevent cross-organization or cross-currency references.

Statement lines and imported session evidence are immutable. An open session can be finalized or voided through audited manager-only RPCs; a voided session preserves its evidence and allows a replacement import. Exact file checksums are unique per bank account across open/finalized sessions, while voided sessions are excluded from that guard. Enforce organization isolation with RLS and manager-only server-side operations. Never expose direct client write access to statement or match tables.

### Matching rules

- Match only within the same organization, bank account, currency and permitted statement period.
- Start with explainable candidate matching: exact signed amount, compatible direction, date window and reference when present. Description similarity may rank candidates but must never establish a match by itself.
- A statement line may match at most one PACTORA movement; a PACTORA movement may be matched at most once within the applicable reconciliation scope. Enforce this in the database, not only in the UI.
- Support manual match, unmatch (while the session is open), and an explicit unmatched / needs-review state.
- Distinguish an imported bank transaction from an internal PACTORA movement. A transfer may appear on two different bank statements, one debit and one credit; each side must be reconciled to the corresponding account-side movement, never to a second invented transfer.
- A match is a reconciliation relationship only. It must not create a receipt, refund, expense payment, transfer, credit note or adjustment, and must not alter an existing source movement.

### Completion and discrepancy handling

A session can currently be finalized only when it contains at least one statement line, every imported line has a match, and opening balance plus the signed imported line amounts equals the bank-provided closing balance. The interface still needs to report unmatched PACTORA movements, duplicate candidates and balance differences separately before finalization.

Do not create automatic balancing entries. Any real-world bank fee, interest, correction or other missing movement must be recorded through a separately authorized and audited financial workflow after the user identifies its nature and supporting evidence. A difference is a warning to investigate, not permission for the software to fabricate an adjustment.

### Audit and acceptance criteria

Record who imported the statement, who confirmed it, every match/unmatch action, session finalization and any void/replacement. Preserve timestamps and source identifiers. Never log full bank account numbers or credentials in application logs.

Before release, automated tests must cover malformed CSV input, delimiter and header mapping, decimal/currency conversion, date validation, duplicate imports, cross-organization access, cross-currency matching, one-to-one match constraints, transfer-side matching, immutable finalized sessions and balance-difference reporting. Browser tests must verify preview, review, matching, cancellation and finalization on desktop and mobile.

### Delivery progress — CSV preview and database foundation

The cash workspace now includes a client-side CSV preview panel. It accepts `.csv` files up to 2 MiB, supports automatic or explicit delimiter selection (semicolon, comma, tab), and displays the first eight rows after parsing. The parser enforces row/column limits, validates consistent row widths and duplicate headers, and handles quoted delimiters, escaped quotes, multiline fields and a UTF-8 BOM. It rejects malformed quote placement, including quotes embedded in unquoted fields and trailing data after a closing quote. Unit tests cover these parser cases. Changing the delimiter reparses the selected file.

The cash workspace still exposes only a local preview: the file is read in the browser, is not uploaded or persisted, and no bank account is selected or matched in the interface. The database migration `20261216000100_bank_statement_reconciliation_foundation.sql` now creates manager-readable, RLS-protected sessions, immutable imported lines and match records, plus audited RPCs for session creation, line import, matching/unmatching, finalization and voiding. Matching is checked against the existing `cash_account_movements` view for organization, account, currency, date, signed amount and direction; it never writes to a financial source ledger. Migration `20261216000200_bank_statement_duplicate_import_guard.sql` prevents the same exact file checksum from being imported twice for the same bank account while a session remains open or finalized. An initial server-action layer now calls the existing manager-protected RPCs for session creation, line import, match/unmatch, finalization and voiding. It validates identifiers, dates, safe integer minor-unit amounts, line limits and lifecycle inputs, then revalidates the cash workspace. The cash workspace now exposes a mapped CSV import panel for active bank accounts. It computes a SHA-256 checksum in the browser, requires a period and opening/closing balances, allows explicit mapping of date, signed amount, description and reference columns, and requires an explicit decimal separator. Dates are validated as ISO or day/month/year; amounts are converted to safe integer minor units using the selected account currency precision, with strict thousands-group validation. It previews parsed rows and rejects out-of-period dates before creating a session and importing lines. A failed line import can be retried against the already-created open session rather than creating a duplicate session. The current panel stops after importing evidence: statement-line review, candidate movement lookup, manual match/unmatch controls, unmatched PACTORA movement reporting and automated database/RLS integration tests remain outstanding.
