# PACTORA PULSE

## Current implementation (beta)

The organization overview renders a server-computed operational indicator for active finance managers, owners and administrators.

### Live inputs

- Active treasury accounts and their current organization-scoped balances, limited to the organization's primary currency.
- Issued invoices in open states, net of recorded payments, issued credit notes and refunds.
- Active CRM opportunities, weighted by their configured probability and limited to the primary currency.

### Current score model

The 0–100 beta score is deliberately transparent:

- Treasury signal: 40 points when the known balance is positive, 25 when it is zero, 0 when negative.
- Receivables signal: up to 35 points, reduced proportionally by the overdue share of outstanding receivables.
- CRM pipeline signal: 25 points when an active weighted pipeline exists, 15 when active opportunities exist but their weighted amount is zero, 10 when there are no active opportunities.

A score is not displayed until at least one active treasury account exists in the primary currency. If any source query fails, the score is suppressed rather than showing a partial result.

### Important limitations

This is an operational beta indicator, not an accounting statement, credit rating, solvency assessment or forecast. It does not yet include supplier payables, payroll, tax liabilities, contract commitments, cash-flow forecasts, multi-currency consolidation or verified bank feeds. The score is calculated on each server-rendered overview request; it is not yet a persisted daily snapshot and does not yet trigger degradation alerts.

### Security and data handling

- The overview checks the authenticated user's active organization membership.
- The Pulse panel is rendered only for finance-capable roles.
- Reads use the existing Supabase server client and organization-scoped queries, preserving database RLS.
- Amounts are aggregated in integer minor units with BigInt; currencies are never mixed.
- No AI inference is used to invent or explain financial facts.

## Next steps

1. Add supplier payables and contractual due dates to the model.
2. Add a persisted daily score snapshot with a deterministic calculation version.
3. Add threshold-based degradation notifications and a history chart.
4. Add tests covering credits, refunds, overdue aging, negative balances, missing accounts, currencies and source-query failures.
5. Validate the feature against a migrated disposable Supabase environment before enabling it broadly.
