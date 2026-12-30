# ADR 0003 — Separate PACTORA platform billing from tenant financial operations

- **Status:** Accepted as an architectural boundary; provider selection remains open.
- **Date:** 2026-12-14
- **Scope:** PACTORA's own plans, subscriptions, renewals and collection of subscription fees.

## Context

PACTORA has two financially related but distinct product concerns:

1. **Platform billing:** a person or organization pays PACTORA for access to a plan, subscription period, premium capability or usage allowance.
2. **Tenant financial operations:** an organization using PACTORA records its own customer receipts, supplier payments, refunds, expenses, cash accounts and transfers.

The second domain already has organization-scoped ledgers and treasury accounts. Reusing those tables for PACTORA's own subscription revenue would mix platform revenue with tenant money, create incorrect tenant ownership, and weaken audit boundaries.

PACTORA is intended to serve customers in Burkina Faso and internationally. Local Mobile Money collection and international card/subscription collection may require different providers, settlement arrangements and legal roles. No provider has yet been approved for production use.

## Decision

### 1. Maintain a separate platform-billing bounded context

Platform billing owns its own customer billing identity, plans, immutable price versions, subscriptions, entitlements, billing documents, payment attempts, provider events, refunds and reconciliation records.

These records belong to the PACTORA platform, not to a tenant organization. A tenant may be associated with a platform subscription, but the subscription must not be represented as a tenant sales invoice or tenant cash movement.

### 2. Keep provider integrations behind server-side adapters

The domain layer must not depend directly on Paddle, CinetPay, PayDunya, Flutterwave or another provider's payload shape.

A provider adapter may:
- create a hosted checkout or payment request;
- verify a transaction using a trusted provider API;
- validate and normalize a webhook;
- request a refund where supported;
- retrieve transaction or subscription state for reconciliation.

Adapters return normalized domain results. Provider secrets remain server-side. Browser-supplied success URLs, query parameters, screenshots and client state are never authoritative payment confirmation.

### 3. Treat the internal billing ledger as the platform source of truth

A subscription becomes active, renews, becomes past due, or is cancelled only after a validated server-side event or an explicit, audited administrative decision supported by independent transaction verification.

A provider checkout redirect is not proof of payment. Webhooks must be authenticated, idempotent, replay-safe and tolerant of duplicate or out-of-order delivery. Reconciliation must be possible against provider transaction references.

### 4. Make entitlements independent of checkout

Plan capabilities and limits are evaluated by server-side authorization and quota checks. Hiding a button in the interface is not an entitlement control.

Entitlements must be derived from the current subscription state and its effective period, with an explicit policy for trials, grace periods, unpaid invoices, cancellation at period end and refunds.

### 5. Keep provider selection open

A provider is not selected merely because its API is technically accessible. Before implementation, verify merchant eligibility for a Burkina Faso-based business, payout destination and currency, settlement timing, supported customer countries, recurring billing support, Mobile Money coverage, card acceptance, refunds, chargebacks, webhook security, fees, tax responsibilities and contractual restrictions.

A Merchant of Record and a payment processor are not interchangeable:
- A Merchant of Record may take on defined merchant, tax and billing responsibilities in supported territories.
- A payment processor generally processes payments for the merchant; it does not automatically become the seller of record or assume the merchant's tax obligations.

No production credentials are required during domain design.

## Consequences

- Platform subscription revenue cannot be confused with a tenant's sales, expenses or cash position.
- Provider replacement or multi-provider routing can be introduced without rewriting subscription state logic.
- Payment confirmation and subscription entitlements can be tested without live provider credentials.
- Billing requires its own audit trail, access rules, retention policy and reconciliation process.
- Tax, invoicing and merchant-of-record responsibilities remain explicit launch gates rather than assumptions hidden in code.

## Rejected alternatives

### Reuse tenant sales invoices and cash accounts

Rejected because those ledgers represent tenant-owned commercial activity and must remain isolated by tenant.

### Activate a subscription from the browser redirect

Rejected because redirects and client payloads can be forged, replayed or arrive before settlement confirmation.

### Hard-code one provider into subscription actions

Rejected because local collection and international subscription billing may need different provider capabilities, and provider eligibility is not yet confirmed.

## Implementation boundary

This ADR defines the architectural boundary. It does not authorize a production provider, live payment collection, tax treatment, automatic renewals or production database migration. Those require separate implementation and validation.
