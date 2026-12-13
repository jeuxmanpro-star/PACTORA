# Commercial domain

## Scope
The commercial core provides organization-scoped customer/supplier records, quote and invoice headers, line items, and append-only payment entries. It is a ledger-oriented foundation, not yet an accounting or tax-compliance engine.

## Money representation
All monetary values are integer minor units with an ISO 4217 currency code. For XOF, one unit is one FCFA; do not apply a two-decimal assumption. Quantity and tax rate use PostgreSQL numeric types, never binary floating-point in persistence.

## Authorization
- Active organization members can read commercial records.
- Active members can create contacts and sales documents, with created_by = auth.uid().
- Owner/admin/manager can update contacts, documents and line items.
- Payments can be recorded by active members but are append-only from the authenticated API.
- Cross-organization references are rejected by composite foreign keys.
- Client-side deletion is not granted; archive/void workflows preserve history.

## Invariants and release gates
- Document numbers are unique per organization.
- Totals must equal subtotal + tax; line calculations must be computed and verified by trusted server logic before persistence.
- A payment is a record of an event, not a mutable balance. Outstanding balance is derived from posted payments and must be reconciled by a trusted transaction.
- This migration has not been applied to a live database. PostgreSQL integration, RLS role-matrix tests, transaction-safe numbering, tax rounding, audit event writes and legal review remain release gates.
