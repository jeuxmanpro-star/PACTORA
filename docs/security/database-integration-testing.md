# PostgreSQL migration and security integration tests

The CI pipeline now provisions an ephemeral PostgreSQL 16 service and applies every file in `supabase/migrations` in lexicographic order. It uses a deliberately small compatibility fixture for the Supabase interfaces referenced by these migrations:

- `auth.users`, `auth.uid()` and `auth.jwt()`;
- the `authenticated`, `anon` and `service_role` database roles;
- `storage.buckets`, `storage.objects` and `storage.foldername()`.

This fixture is only a migration/RLS test harness. It is not the Supabase Auth server, PostgREST, Realtime, Edge Functions or the production Storage service.

## Run locally

A PostgreSQL 16 server and `psql` client are required:

```bash
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres npm run test:db
```

The test expects an empty disposable database. It creates roles and schemas and applies the repository migrations. Do not point it at a shared or production database.

## Isolated Supabase service smoke test

The repository includes a local Supabase CLI configuration in `supabase/config.toml` and a service-level smoke test. It exercises the actual local Supabase Auth, PostgREST/RLS and Storage services rather than the PostgreSQL compatibility fixture.

Requirements: Docker, the Supabase CLI and the project dependencies installed. From the repository root, run:

```bash
supabase start
npm run test:supabase:local
```

The runner first executes `supabase db reset`, which destroys and recreates the local Supabase database and reapplies every repository migration. It then obtains the local API URL and anon key from the CLI and runs `scripts/supabase-local-smoke.mjs`.

The smoke test:
- Creates four independent Auth accounts (local email confirmation is disabled in this disposable configuration).
- Confirms the Auth database trigger creates the owner profile.
- Creates an organization through the authenticated RPC.
- Verifies the owner can read the organization while an unrelated account cannot.
- Creates a one-time viewer invitation, rejects acceptance by an account with a different email, accepts it from the matching Auth identity, verifies the invited member can read the organization but cannot create business contacts, and rejects replay of the accepted invitation. It also revokes a second invitation and verifies the matching invited identity cannot use the revoked token or obtain membership.
- Uploads a text object to the private document bucket, registers its immutable version, and verifies the owner can download it while the unrelated account is denied.
- Creates a customer and quote through the authenticated commercial RPC, records acceptance, and converts the accepted quote exactly once into a linked draft invoice.
- Verifies an invited viewer cannot record invoice payments or refunds, even when the invoice and amount would otherwise be valid.
- Issues the invoice and a linked credit note, records cash payment and refund entries, verifies a refund reopens a settled invoice to `partially_paid`, and verifies a later payment settles it again.
- Reads back the append-only refund ledger and checks the final invoice status through the real local Auth/PostgREST request path.
- Refuses to run unless the API host is localhost/127.0.0.1/::1 and the port is 54321.

This test is intentionally local-only. It does not connect to, reset, or validate a hosted Supabase project. It is a first service integration smoke test, not a complete browser/E2E suite or a substitute for hosted staging validation.

The local service smoke test now also covers the real authenticated quote-to-cash path: quote acceptance, one-time conversion, invoice issuance, credit-note issuance, payment, refund-driven reopening and final re-settlement. These checks complement (rather than replace) the deeper PostgreSQL-only concurrency and financial-boundary assertions below.

## Current assertions

The test applies all migrations and checks:
- Auth profile bootstrap and organization creation.
- One-time invitation creation and acceptance using the invited email, rejection of a mismatched Auth email, and rejection of a revoked invitation.
- Viewer denial for settings changes and document creation.
- Cross-tenant organization visibility denial for an unrelated identity.
- Administrator settings update and audit metadata that records changed field names rather than the new organization values.
- No duplicate audit event for an unchanged settings submission.
- Promotion to member and successful member document creation.
- Private Storage object visibility only after a matching document version is registered.
- Authenticated clients cannot write directly to the append-only audit log.
- Automatic per-organization/year/type document numbering, including rollback of a failed allocation.
- Credit-note creation linked to an issued invoice, AVO numbering, draft reservations and the aggregate credit ceiling.
- Rejection of credit notes that exceed the source invoice value or are created through the generic unlinked-document RPC.
- Refund eligibility, cumulative cash-refund ceiling, credit-note allocation ceiling and append-only behavior.
- Rejection of payment amounts above the net receivable after issued credit notes.
- Invoice status reconciliation after payments, issued credits and refunds, including reopening a settled invoice after a refund and re-settling it with a later payment.
- Direct backward status changes on settled invoices remain rejected; only nested database-triggered reconciliation can reopen financial status.
- Two independent PostgreSQL sessions creating documents concurrently without duplicate generated numbers.
- Two independent PostgreSQL sessions posting individually valid refunds where only one can succeed without exceeding the cash received.
- Two independent PostgreSQL sessions posting individually valid payments against one invoice where only one can succeed without exceeding its total.

## Limits

This fixture validates PostgreSQL migration syntax, database constraints, function behavior and the RLS policies exercised by the assertions. It does not reproduce Supabase's full production role grants, JWT verification, PostgREST request lifecycle, Storage API upload/download behavior, concurrency/load characteristics or network controls. Live Supabase staging validation remains mandatory before production deployment.

## Commercial and payment ledger assertions

The integration suite also creates a customer, quote and invoice through the atomic RPC and verifies:
- Database-derived line and document totals, even when the submitted JSON includes forged line-total fields.
- Rollback of the document header when a line violates a database constraint.
- Invoice-only payment eligibility and rejection of quote payments.
- Correct partial-payment and paid status transitions.
- Rejection of an amount one minor unit above the outstanding balance.
- Rejection of backwards status transitions after settlement.
- Denial of direct client updates to calculated aggregate totals.
- Audit events for document creation, status changes and payment entries.

Credit-note and payment-ledger assertions include sequential balance/status reconciliation. Refund and payment concurrency are each tested with two independent `psql` sessions: both requests are individually valid, but their combined amount exceeds the available cash or invoice balance, so the invoice-row lock must allow exactly one. The numbering race test separately verifies distinct document numbers and the final counter value.
