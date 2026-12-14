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

A null account means the financial event is recorded but has not been attributed to a cash account. Such rows must not be silently assigned to a guessed account and are excluded from per-account balances until reconciled by an authorized workflow.

The source payment/refund/expense-payment records remain the source of truth. The treasury balance view reads those rows; it does not copy them into another movement ledger.

## Internal transfers

`cash_transfers` is a separate append-only ledger because moving funds between two accounts is not a customer receipt or supplier expense. Each transfer is one atomic record with source account, destination account, amount, currency and date. Both accounts must be active, belong to the same organization, share the same currency and have an opening date no later than the transfer date.

The transfer RPC locks both account rows in deterministic UUID order to prevent reciprocal-transfer deadlocks. The transfer decreases the source balance and increases the destination balance by the same amount. It has no effect on the organization's aggregate cash position.

## Balance calculation

For each account:

`balance = opening balance + attributed receipts - attributed refunds - attributed expense payments - outgoing transfers + incoming transfers`

All calculations use exact integer/numeric arithmetic. Currency is never mixed. Balances are derived at query time and are not stored as mutable account totals.

## Authorization and audit

- Only active organization managers (owner, admin or manager) can create/archive accounts, attribute movements, transfer funds or view treasury accounts and balances.
- Account and transfer tables have RLS enabled and no direct client write grants.
- Creation, archive and transfer operations are audited.
- Account identity/opening balance and transfer records are immutable.
- Composite foreign keys enforce organization and currency consistency.
- Existing unattributed rows remain valid and are not automatically assigned.

## Current implementation boundary

The migration adds account creation, archiving, immutable internal transfers, optional account attribution on the three existing financial ledgers, an account-aware expense-payment RPC and a manager-only derived balance view.

This is the treasury foundation, not yet a full bank reconciliation product. The following remain separate work:
- user interface for account management, attribution and transfer entry;
- a queue/report for unattributed historical movements;
- bank statement import and transaction matching;
- reconciliation sessions, statement balances and controlled adjustments;
- cash-flow forecasting, which must distinguish forecasts from posted movements;
- provider synchronization for banks and Mobile Money;
- audit review and end-to-end testing of the complete treasury workflow.

PACTORA must never infer a bank balance from invoices, expense commitments or payment methods. Only posted, attributed movements and an explicit opening balance contribute to an account balance.
