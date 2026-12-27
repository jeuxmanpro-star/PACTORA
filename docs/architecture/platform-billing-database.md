# Platform billing database boundary

**Migration:** `20261214150000_platform_billing_core.sql`  
**Status:** Provider-neutral database foundation and organization billing overview/profile UI are implemented on `main`; provider integration and customer checkout are not implemented.

## Purpose and ownership

This schema records what customers owe PACTORA for platform access. It is not part of a customer organization's commercial ledger.

| PACTORA platform billing | Tenant financial operations |
|---|---|
| `platform_billing_accounts` | Tenant customer and supplier contacts |
| `platform_billing_plans`, `platform_billing_prices` | Tenant quotes and sales invoices |
| `platform_subscriptions` | Tenant expense and budget records |
| `platform_billing_invoices` | Tenant sales payments and refunds |
| `platform_payment_attempts` | Tenant cash, bank and Mobile Money accounts |
| `platform_provider_events` | Tenant cash movement and reconciliation |
| `platform_billing_audit_events` | Tenant `audit_logs` |

Do not route platform subscription receipts through a tenant cash account or create a tenant sales invoice to represent a PACTORA subscription.

## Database objects

- **Plan catalog:** stable plan codes and public, active catalog metadata.
- **Price versions:** currency-specific amounts in minor units, billing interval, version and effective dates. Published commercial terms cannot be edited in place; a new version is required.
- **Billing account:** one platform billing identity per organization, with normalized billing email, legal name and country code.
- **Subscription:** immutable account and agreed-price references, explicit lifecycle status, period boundaries and optional provider subscription reference.
- **Platform invoice:** independent invoice number, currency, exact integer totals, billing period and payment state.
- **Payment attempt:** one collection attempt with a provider code, globally unique idempotency key, exact invoice amount and optional provider transaction reference.
- **Provider event inbox:** provider/event uniqueness, normalized event data, payload SHA-256, verified-signature timestamp and retry/processing state. Raw request headers and raw webhook bodies are not stored by this schema.
- **Platform billing audit events:** append-only event history for subscription, invoice, payment-attempt and billing-identity changes.

## Security boundaries

1. Public and authenticated users can read only active plans and currently effective active prices.
2. Only organization owners and administrators can read or update the organization's platform billing identity and inspect its subscription, platform invoices, payment attempts and billing audit history.
3. A regular member, viewer or unrelated user cannot enumerate another organization's billing data.
4. Authenticated clients receive no direct insert, update or delete privileges on billing ledgers. The billing identity RPC verifies the current user and organization-admin role itself.
5. Platform subscriptions, invoices, payment attempts, provider events and audit history are writable by trusted server-side operations only.
6. Provider events require a verified-signature timestamp, a unique provider/event identifier and a normalized, size-bounded JSON object. Evidence fields are immutable after receipt.
7. Provider event processing has explicit retry states and a monotonic attempt counter; processed and ignored events are terminal.
8. Subscription and payment-attempt transitions are guarded in PostgreSQL, not only in application code.
9. New subscriptions begin incomplete, new invoices begin as drafts, new payment attempts begin as created, and verified provider events enter the inbox as received.
10. A payment attempt must match the exact amount and currency of an open platform invoice. Only one in-flight or settled payment attempt is allowed per invoice.
11. A successful payment attempt atomically settles its invoice. An invoice cannot be marked paid without a matching succeeded attempt.
12. A subscription cannot enter or extend an active billing period unless a paid platform invoice matches that exact subscription and period.
13. Issued invoice terms, agreed subscription price references, payment-attempt identity/amount, verified provider evidence and published price terms are immutable.

## Operational implications

- All amounts are integer minor units; no floating-point money is stored.
- Currency is stored on every price, invoice and payment attempt. No implicit conversion occurs.
- Provider identifiers are normalized as strings; provider-specific payload semantics belong in adapters.
- The schema intentionally does not select Paddle, CinetPay, PayDunya, Flutterwave or any other provider.
- The schema does not expose checkout URLs, execute refunds or implement recurring collection. The organization billing page reads the ledger and updates the audited billing identity; payment collection remains a separate provider integration workstream.
- A verified provider event still needs a server-side handler that checks expected customer, invoice, amount, currency and state before changing the payment attempt.
- The `service_role` must remain server-only. Never expose it in browser bundles, URLs, logs or client-readable configuration.

## Validation

The database integration suite applies every migration to PostgreSQL and checks:
- public catalog visibility versus private billing records;
- owner/admin access versus member and outsider denial;
- no direct authenticated writes to platform financial ledgers;
- idempotent billing identity updates and privacy-safe audit metadata;
- exact invoice amount matching and single in-flight payment attempts;
- subscription and payment-attempt transition guards;
- automatic invoice settlement after confirmed payment;
- provider event evidence immutability, retry progression and terminal states;
- published price-version immutability.

Passing the repository CI validates the migration and test suite against its local PostgreSQL/Supabase integration environment. It does not prove that a live provider account, production Supabase project, legal/tax treatment or customer checkout is ready.
