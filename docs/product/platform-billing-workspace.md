# Platform billing workspace

## Scope

The organization billing workspace is the administrative surface for PACTORA's own SaaS subscription. It is deliberately separate from the organization's customer invoices, expenses, refunds, treasury and supplier payments.

Route: `/app/[organizationId]/billing`.

Only active organization owners and administrators can open the page. The database RLS policies remain authoritative for account, subscription, invoice, payment-attempt and audit reads. Billing identity writes use the `upsert_platform_billing_account` RPC, which independently checks the caller's organization-admin role and writes an audit event.

## Included

- Edit the platform billing identity (billing email, legal name and country).
- Read the current subscription and billing period when one exists.
- Read effective plan entitlements and period usage through the server-authenticated RPC.
- Read recent platform invoices and payment attempts.
- Browse active public plan and price catalog entries.
- Explicit empty states when no account, subscription, entitlement, invoice, attempt or public price is configured.
- Responsive layout and existing light/dark workspace theme.

## Deliberate non-features

This page does not create subscriptions, initiate payment, cancel plans, issue invoices, or confirm provider transactions. No checkout provider is connected by this change. The UI explicitly says so rather than presenting a nonfunctional purchase button.

A provider adapter, signed webhook processing, subscription transition service and verified payment confirmation are prerequisites for enabling purchase and lifecycle actions. A screenshot or client-submitted status must never grant entitlements.

## Data and security

- The authenticated Supabase server client is used for reads; service-role credentials are not used by the page.
- Organization ID from the route is not treated as authorization; membership and role are checked server-side.
- Database RLS protects all billing ledger reads. A dedicated historical-read policy lets only an organization owner/admin inspect the exact plan and immutable price attached to its own subscription after those catalog entries are retired; regular members and unrelated organizations cannot read them.
- The write RPC is validated again in PostgreSQL and only records changed identity fields in audit metadata.
- Amounts are rendered from stored integer minor units with XOF/XAF zero-decimal handling.
- Empty catalog and ledger states are represented as empty, not sample data.

## Validation

The route is covered by repository CI typecheck, lint, unit tests, PostgreSQL migration/security integration and production build. Hosted production Supabase, external payment-provider and live checkout validation remain separate deployment tasks.
