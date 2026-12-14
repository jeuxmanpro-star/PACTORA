# PACTORA — SaaS subscription and billing domain

## Separation of ledgers

This domain bills an organization for using PACTORA. It is not the organization's customer invoicing, supplier expenses, treasury accounts, Mobile Money receipts or refunds. Subscription invoices and payment attempts live in dedicated tables and never enter tenant cash balances.

## Current foundation

- Public plan catalogue: Essentiel, Équipe, Business and Entreprise.
- Entitlements stored centrally and resolved server-side for each active organization member.
- New organizations receive an Essentiel subscription in the same transaction as workspace creation.
- One organization-level subscription record; one lifetime trial record per organization.
- Owner/admin-only 14-day Équipe trial, with a maximum configurable duration of 30 days and no payment method.
- Expired trials resolve to Essentiel entitlements automatically, without relying on a scheduled job to protect feature access.
- Dedicated plan-price, subscription-invoice, payment-attempt and append-only event tables are ready for controlled server-side billing operations.
- Browser roles cannot write subscription state, prices, invoices, payment attempts or subscription history.
- Subscription invoices are visible only to organization owners/admins. The current subscription and effective entitlements are visible to active members.

## Explicitly not enabled yet

No plan prices have been published. No provider checkout, webhook, automatic renewal, proration, refunds, dunning, tax calculation or paid-plan activation is enabled. Provider candidates must be evaluated for Burkina Faso and target markets before integration. A provider callback must be authenticated, idempotent, amount/currency/reference checked, and processed through a server-only service role.

## Data model

- `subscription_plans`: plan catalogue and feature limits.
- `subscription_plan_prices`: effective-dated monthly/yearly prices by currency.
- `organization_subscriptions`: current subscription state per workspace.
- `organization_subscription_trials`: immutable one-time trial record.
- `subscription_invoices`: PACTORA-issued subscription invoices.
- `subscription_payment_attempts`: provider payment lifecycle.
- `subscription_events`: append-only subscription audit events.

## Entitlement enforcement

Use `get_organization_entitlements(organization_id)` to resolve effective limits and feature flags, or `organization_has_entitlement(organization_id, key)` for boolean capabilities. These functions require an authenticated active organization member. Feature gates must be enforced on the server or database, not only hidden in the interface.

## Release gates

Before charging customers: finalize regional price/currency/tax policy; validate provider availability and settlement for Burkina Faso and other target markets; implement signed/idempotent webhook ingestion; reconcile successful payment against invoice and subscription period atomically; add retries, grace periods, cancellation and refund workflows; and run provider sandbox tests. Never activate a paid entitlement from a browser redirect alone.
