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

## Remboursements d'avoirs fournisseurs reçus

Un avoir fournisseur peut être utilisé de deux façons mutuellement plafonnées par son solde restant : être affecté à une dépense fournisseur ou être remboursé réellement en trésorerie.

- Un remboursement est une écriture entrante append-only, liée à l'avoir source et à un compte de trésorerie actif de la même organisation et de la même devise.
- La somme des affectations et des remboursements ne peut jamais dépasser le montant initial de l'avoir. Les deux opérations verrouillent la ligne de l'avoir avant de calculer le disponible ; les remboursements verrouillent aussi le compte de destination.
- Le remboursement conserve la date de valeur, le mode de réception, la référence bancaire/reçu, l'auteur et le compte crédité. Les preuves ne peuvent être ni modifiées ni supprimées.
- Les remboursements apparaissent comme entrées dans le journal de trésorerie et augmentent le solde dérivé du compte. Ils sont aussi pris en compte dans le calcul de liquidité disponible pour les décaissements et transferts ultérieurs.
- Un remboursement ne modifie pas rétroactivement le statut d'une dépense déjà réglée et ne se confond pas avec une affectation de crédit.

## Current implementation boundary

The treasury migrations add account creation, archiving, immutable internal transfers, optional account attribution on the three existing financial ledgers, an account-aware expense-payment RPC, immutable historical movement attribution and manager-only derived balance/activity views.

The current workspace interface now supports account creation and archival, opening-balance capture, account balance and activity views, historical movement attribution, internal transfer entry, and supplier-credit cash refund receipt recording. These workflows are server-authorized and backed by immutable database records. Browser-level end-to-end validation and responsive-device QA remain outstanding.

This is the treasury foundation, not yet a full bank reconciliation product. The following remain separate work:
- bank statement import and transaction matching against the reconciled source movements;
- reconciliation sessions, statement balances and controlled adjustments;
- cash-flow forecasting, which must distinguish forecasts from posted movements;
- provider synchronization for banks and Mobile Money;
- end-to-end browser testing of the complete historical attribution workflow and its mobile presentation.

PACTORA must never infer a bank balance from invoices, expense commitments or payment methods. Only posted, attributed movements and an explicit opening balance contribute to an account balance.
