# Platform billing and subscriptions

**Status:** Domain specification — provider and commercial policies not yet selected.

## 1. Purpose

PACTORA must be able to sell its own access plans to individuals and organizations in Burkina Faso and internationally. This document defines the platform-billing domain independently of the financial operations that PACTORA customers perform inside their workspaces.

This is a product and architecture specification, not a claim that subscription checkout or recurring collection is already implemented.

## 2. Two separate financial domains

### 2.1 PACTORA platform billing

A customer pays PACTORA for:
- a plan or subscription;
- a billing period or renewal;
- a premium module or add-on;
- an explicitly priced usage allowance or overage, if introduced.

Platform billing records the amount owed to PACTORA, the collection attempt, the provider transaction, the subscription period and the entitlement decision.

### 2.2 Tenant financial operations

An organization using PACTORA records its own:
- customer receipts and invoice payments;
- supplier payments and expenses;
- refunds and credit notes;
- cash, bank and Mobile Money accounts;
- transfers and historical movement attribution.

These events remain in the tenant's organization-scoped ledgers. A tenant payment method or cash account must never be reused as the collection account for PACTORA subscriptions.

## 3. Domain concepts

The following are conceptual records. Exact table names, constraints and migrations must be designed in a later implementation proposal.

| Concept | Responsibility |
|---|---|
| Billing customer | Platform-level identity and billing contact for the payer |
| Plan | Stable commercial offer and feature family |
| Price version | Immutable amount, currency, billing interval and effective dates |
| Subscription | Customer's agreement, current state and billing period |
| Subscription item | Plan/add-on quantity or priced component |
| Entitlement | Server-enforced capability, quota or limit granted by a plan |
| Billing document | Platform-issued invoice, receipt, credit or adjustment record |
| Payment attempt | A single attempt to collect a specific amount |
| Provider transaction | Provider reference and normalized settlement facts |
| Provider event | Authenticated webhook or verified provider event, stored idempotently |
| Refund | A platform-initiated or provider-confirmed reversal |
| Reconciliation record | Comparison between internal billing state and provider settlement data |

A price version must not be edited in place after it has been used by a subscription or invoice. New prices create new versions; existing customers retain the agreed price unless an explicit plan-change policy says otherwise.

## 4. Subscription lifecycle

The internal state model must distinguish the commercial agreement from the status of a particular payment.

Suggested subscription states:
- `incomplete`: checkout or initial collection has not been confirmed;
- `trialing`: a time-bounded trial is active;
- `active`: paid or otherwise valid access is active for the current period;
- `past_due`: a renewal or invoice is unpaid after its due point;
- `paused`: access or renewal is intentionally suspended under policy;
- `cancel_at_period_end`: cancellation is scheduled but current access remains valid until the period ends;
- `canceled`: the subscription has ended;
- `expired`: the subscription period ended without renewal.

The implementation must define allowed transitions explicitly. It must reject arbitrary client-requested status changes. Provider events and administrative decisions must be audited with actor, source, timestamp and reason.

Suggested payment-attempt states:
- `created`;
- `requires_action`;
- `processing`;
- `succeeded`;
- `failed`;
- `canceled`;
- `partially_refunded`;
- `refunded`.

A successful payment attempt does not, by itself, determine every subscription transition. The billing service must also verify the amount, currency, customer, subscription, invoice and billing period to which the payment is applied.

## 5. Entitlement policy

Plans grant capabilities and limits; subscription status determines when those grants are effective.

Examples of entitlements:
- number of active team members;
- document storage allowance;
- monthly document or workflow volume;
- access to selected modules;
- API access and rate limits;
- automation or AI usage allowance;
- support tier.

Rules:
1. Enforce entitlements on the server and, where appropriate, in database operations.
2. Treat UI gating as presentation only.
3. Record the plan and price version that produced an entitlement.
4. Define whether usage resets by calendar month or subscription anniversary.
5. Define grace-period behavior for failed renewals.
6. Define how plan downgrades handle existing data above a new limit; never silently delete customer data.
7. Keep billing administrators distinct from ordinary workspace members where possible.

## 6. Provider adapter contract

The billing domain should depend on a small normalized interface rather than provider-specific SDKs throughout the application.

Required adapter capabilities, where supported:
- create a checkout/payment session using an internal payment-attempt ID as the idempotency reference;
- verify a payment or subscription directly with the provider;
- validate webhook signatures against the exact raw request body;
- normalize provider events into internal event types;
- retrieve a transaction by provider reference for reconciliation;
- request a refund and return a normalized result.

Each adapter must declare its supported countries, presentment currencies, settlement currencies, payment methods, recurring-payment capabilities, refund behavior and webhook-signature scheme. Unsupported capabilities must be explicit; the domain must not pretend all providers behave identically.

## 7. Payment confirmation and webhook security

A browser redirect, a screenshot, a copied SMS, or a user-entered transaction label is not sufficient evidence to activate or renew a subscription.

A trusted confirmation requires one of:
- a valid provider webhook whose signature and event semantics have been verified; or
- a server-to-server transaction lookup that confirms the expected transaction; or
- an explicit administrative reconciliation supported by independent evidence from the provider's trusted dashboard or settlement report.

Webhook processing must:
1. read the exact raw request body;
2. verify the provider signature and timestamp according to provider requirements;
3. reject invalid signatures before changing billing state;
4. persist the provider event under a unique provider/event identifier;
5. process the event idempotently;
6. lock or otherwise serialize the affected payment attempt, invoice and subscription;
7. validate customer, amount, currency, provider reference and expected state;
8. apply the state transition and audit record atomically;
9. tolerate duplicates and out-of-order events;
10. expose failed processing for safe retry and reconciliation.

Provider event payloads are untrusted input. Never execute instructions or accept arbitrary URLs contained in a payload.

## 8. Manual verification fallback

A manual verification workflow may be useful when a provider supports asynchronous local collection or when automated confirmation is temporarily unavailable.

It must not activate access from an uploaded screenshot alone. The operator must independently verify the transaction using a provider reference, trusted provider portal or settlement report. The record must include the verifier, verification source, timestamp, amount, currency, payer reference, decision and audit trail.

Where practical, high-value or exceptional manual approvals should require a second authorized reviewer. A manual verification decision must be distinguishable from a provider-confirmed event in reporting.

## 9. International and regional collection

Provider selection is an unresolved commercial and legal decision. Candidate research has included Paddle, CinetPay, PayDunya and Flutterwave, but none is approved for production in this specification.

Before selecting a provider, obtain written or official confirmation for:
- merchant onboarding eligibility for a Burkina Faso-established business;
- beneficial-owner and business-document requirements;
- payout availability to the intended bank or settlement account;
- settlement currencies and conversion costs;
- supported buyer countries and payment currencies;
- local Mobile Money methods and their actual Burkina Faso coverage;
- recurring billing and off-session renewal support;
- card acceptance and 3-D Secure behavior;
- refund and dispute handling;
- webhook signature and retry guarantees;
- total fees, fixed fees, reserves and settlement delays;
- tax invoices, VAT/sales-tax collection and Merchant of Record responsibilities;
- account termination, reserves and dispute liabilities.

A Merchant of Record and a payment processor have different legal and operational responsibilities. The final architecture must match the chosen contracting model. Do not assume that a provider's global card coverage means a Burkina Faso merchant can onboard or receive payouts.

## 10. Pricing and currency rules

- Store money as integer minor units or exact database numeric values; never use floating-point arithmetic for authoritative totals.
- Store ISO 4217 currency with every price, invoice and payment attempt.
- Respect currency fraction digits: XOF has zero fractional digits, while EUR and USD use two.
- Never silently convert a price or payment between currencies.
- Preserve the exact price version and currency accepted at checkout.
- Define price display, tax inclusion and rounding policy before public launch.
- Do not use a provider's settlement amount as the customer's original presentment amount.

## 11. Failure, renewal and cancellation policy

Before launch, define:
- renewal schedule and retry cadence;
- grace period and restricted-access behavior;
- customer notification channels and timing;
- whether a failed renewal pauses, downgrades or cancels access;
- cancellation effective immediately or at period end;
- prorated upgrades/downgrades, if supported;
- refunds and partial refunds;
- chargeback/dispute behavior;
- treatment of data and exports after expiration;
- manual recovery and customer support escalation.

A failed payment must not erase a subscription's history. A refund must not silently rewrite the original successful payment; it creates a separate, linked reversal record.

## 12. Implementation sequence and release gates

### Phase A — commercial policy
- define target customer segments and plan packaging;
- define billing interval, trial and grace-period policy;
- define the legal seller and payout arrangement;
- select supported initial countries and currencies.

### Phase B — provider-neutral billing core
- model billing customers, plans, immutable prices and subscriptions;
- model payment attempts, invoices, provider events and refunds;
- define state transitions and idempotency;
- implement server-side entitlements and audit events;
- test the domain without external provider credentials.

### Phase C — provider integration
- select one provider for a narrowly defined launch market;
- implement the adapter and hosted checkout;
- verify signatures and server-to-server payment status;
- test duplicate, delayed, forged and out-of-order events;
- reconcile provider transactions against the internal ledger.

### Phase D — customer lifecycle
- subscription management and billing history;
- renewal failures, grace periods and notifications;
- cancellation, plan changes and refunds;
- support and reconciliation operations.

### Phase E — launch readiness
- merchant onboarding and payout test;
- legal and tax review;
- security review of webhooks and billing permissions;
- restore and reconciliation drills;
- staging checkout with real provider test credentials;
- explicit production approval.

## 13. Current implementation status (27 December 2026)

The following platform-billing foundations are present on `main`:
- separate platform billing plans, immutable price versions, organization billing accounts, subscriptions, invoices, payment attempts, provider-event inbox and append-only billing audit events;
- PostgreSQL-enforced invoice/payment/subscription transitions, idempotency and exact amount/currency matching;
- plan entitlement definitions, period snapshots, effective-entitlement reads and server-only usage consumption;
- owner/administrator RLS boundaries and an audited billing-identity RPC;
- a customer-facing organization page for billing identity, subscription state, active catalog prices, invoice history and payment-attempt history.

The following remain deliberately unavailable:
- no public plan prices are seeded or commercially approved;
- no platform subscription checkout or automatic renewal is connected;
- no production provider is selected and no live provider credentials are configured;
- entitlement consumption is not yet wired to every metered product operation;
- merchant eligibility, payout, tax, legal and support responsibilities remain launch gates.

The billing page does not initiate payments or infer that a subscription is active. Only a server-verified provider event or a separately audited administrative reconciliation may settle an invoice or activate a period.

This document distinguishes implemented database/UI foundations from capabilities that are not yet operational in production.


## 14. Provider research (27 December 2026)

The existing marketplace integration provides a reusable server-side CinetPay adapter restricted to Burkina Faso and XOF. CinetPay's official API Direct documentation lists Burkina Faso among its collection markets, supports Mobile Money and cards, and documents server-side payment initialization plus signed webhooks and status verification. This is evidence for a local one-time collection candidate, not proof of recurring subscription support or of this merchant's production onboarding. References:
- https://cinetpay.com/products/api-direct
- https://cinetpay.com/products/payments

Flutterwave's official Mobile Money documentation explicitly lists Burkina Faso (BF), XOF, Orange Money and MobiCash. Its payment-plan API documents recurring intervals, but that does not establish that a Burkina Faso merchant can onboard for recurring card collection or that Mobile Money can be charged off-session. References:
- https://developer.flutterwave.com/docs/collections-inflow/mobile-money
- https://developer.flutterwave.com/api/payment-plans/create-payment-plan-1

Engineering conclusion: reuse the existing CinetPay adapter only as a potential one-time Burkina Faso/XOF integration after commercial approval. Do not assume recurring collection. Keep the provider-neutral ledger and adapter boundary; provider selection, merchant eligibility, fees, payouts, tax responsibilities and renewal policy remain explicit approval gates.
