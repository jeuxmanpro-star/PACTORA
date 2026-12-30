# Platform entitlements and usage metering

**Migration:** `20261214150100_platform_entitlements_usage.sql`  
**Depends on:** the platform billing core in the parent change.  
**Status:** Database grants, snapshots, access API and usage meter are implemented on `main`; product-module enforcement is still incomplete.

## 1. Purpose

A paid subscription is useful only when the application can enforce what the plan grants. This layer turns a plan's commercial configuration into a period-bound entitlement snapshot and provides a server-only usage meter.

The entitlements belong to PACTORA's platform subscription. They do not replace tenant permissions, document access checks, organization roles or module-specific authorization.

## 2. Typed entitlement definitions

Each entitlement has a stable key and one of two types:

- **Boolean:** a capability is enabled or disabled, such as advanced reporting.
- **Quantity:** a measured allowance with a unit and either a finite limit or an explicit unlimited setting, such as documents per month or automation runs.

Keys, value types and units are immutable. A definition can be deactivated without rewriting historical snapshots.

Plan configuration is stored in `platform_plan_entitlements`. Invalid combinations are rejected by a database trigger; a boolean capability cannot carry a quota, and a quantity entitlement must be disabled, finite, or explicitly unlimited.

## 3. Period-bound subscription snapshots

When a subscription enters `trialing` or `active`, or its billing period changes, PostgreSQL snapshots the plan's entitlement configuration into `platform_subscription_entitlements`.

The snapshot records:
- the subscription and billing account;
- entitlement key, type and unit;
- enabled state and finite/unlimited quantity;
- the exact source price version;
- the subscription period start and end.

A later change to plan configuration does not rewrite a customer's existing period grant. A new snapshot is created on the next eligible subscription period. Previous snapshots remain available to trusted server operations for historical reconciliation.

Effective access is evaluated against the current subscription state and current period. Paused, past-due, canceled or expired subscriptions do not receive effective entitlements under the initial policy.

## 4. Read API

`get_effective_platform_entitlements(organization_id)` is callable by authenticated organization members. It verifies active membership and returns only the caller's own current subscription grants.

For quantity entitlements it includes:
- configured limit;
- whether the entitlement is unlimited;
- quantity already used;
- remaining quantity for finite limits;
- effective period boundaries.

The raw snapshot, counter and usage-event tables are not directly readable by authenticated clients.

## 5. Server-only consumption API

`consume_platform_entitlement(...)` is executable only by `service_role`. It is intended for trusted server-side code after the relevant module has completed its own business-permission checks.

The caller must provide the organization, the actor user ID obtained from the verified server session, the entitlement key, quantity, idempotency key and bounded metadata. The function verifies that the actor is an active owner, administrator, manager or member; viewers and unrelated users are rejected.

Consumption is serialized on the active subscription row and locks the operator membership for the duration of the transaction. It then:
1. verifies that the subscription is active or trialing in the current period;
2. finds an enabled quantity entitlement snapshot;
3. checks the requested quantity against the finite quota, unless explicitly unlimited;
4. increments the period-specific counter atomically;
5. inserts an immutable usage event with a unique per-account idempotency key;
6. returns the event ID, resulting usage, limit and unlimited flag.

A repeated request with the same idempotency key and same entitlement/quantity returns the original event without consuming quota twice. Reusing that key with a different entitlement or quantity is rejected. If the quota check or event insert fails, the transaction rolls back the counter update.

Boolean entitlements are queried through the read API and cannot be consumed as quantities.

## 6. Data protection

- Definitions and active plan grants are public catalog data.
- Subscription snapshots, usage counters and usage events have RLS enabled and no direct client grants.
- Snapshot and usage-event rows are append-only, including for the service role.
- Only the trusted server role can call the usage mutation function.
- Usage metadata must be a JSON object with a strict size limit.
- Usage quantities are integer values; no floating-point accounting is used.
- Counters are keyed by subscription-period snapshot, so a new billing period starts with a new counter without erasing history.

## 7. Integration boundary

This migration establishes the authoritative database API. It does not yet wire every product module to call the usage meter. Each metered operation must be integrated in its server action or service after module-specific authorization and before committing the corresponding resource, using a stable idempotency key tied to that operation.

The service-role key must remain server-only. A browser must never call the consumption API or choose an arbitrary actor identity.

The generic helper performs its own database transaction; it cannot make a separate document/database write atomic with quota consumption. Therefore:
- for non-transactional work such as starting an AI or automation run, define the charge point explicitly and use a stable operation idempotency key;
- for database-backed resource creation, do not consume quota in a separate call before the resource write unless charging on admission is the intentional product policy;
- where the resource and quota must succeed or fail together, implement a combined database RPC or a reservation/commit/release workflow before wiring that module.

## 8. Validation

The integration suite covers:
- active plan catalog visibility;
- owner/member entitlement reads and outsider denial;
- server-only usage mutation and raw ledger privacy;
- finite quota exhaustion and explicit unlimited usage;
- boolean-versus-quantity type enforcement;
- idempotent retries and idempotency-key payload mismatch;
- viewer denial;
- plan configuration changes not rewriting existing snapshots;
- append-only usage events and subscription entitlement snapshots.

Passing repository CI validates the schema and integration suite in the disposable PostgreSQL/Supabase environment. It does not mean all application modules have been wired to consume quotas yet.
