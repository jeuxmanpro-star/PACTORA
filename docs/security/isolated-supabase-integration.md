# Isolated Supabase integration and staging runbook

## Purpose and safety boundary

The PostgreSQL 16 CI fixture validates migrations, selected RLS policies, database functions and concurrency. It is not a running Supabase stack. This runbook defines the next validation layer without connecting or deploying anything automatically.

**Use a dedicated disposable Supabase project** for integration testing. Do not use production, a shared team project, or a project containing real customer data. Do not apply migrations to any remote project until its project reference, owner, backup/recovery plan and explicit approval have been confirmed.

## 1. Local environment preflight

Requirements: Node.js 20.11+ and the repository dependencies.

Set the public variables in the shell from a local, uncommitted environment file, then run:

```bash
set -a
. ./.env.local
set +a
npm run supabase:preflight
```

Required:
- `NEXT_PUBLIC_SUPABASE_URL`: the local Supabase URL or dedicated test-project URL.
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the matching public anonymous/publishable key.

Optional:
- `NEXT_PUBLIC_APP_URL`: the exact application origin used for Auth redirects.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only and unnecessary for ordinary user-scoped application flows.
- `CRON_SECRET`: a high-entropy server-only secret used to authenticate the scheduled contract-reminder endpoint.

Never prefix a service-role or secret key with `NEXT_PUBLIC_`. Never paste keys into commits, issues, logs or test snapshots. The preflight checks presence and URL shape; it does not prove that the URL and key belong to the same project or that the project is reachable.

## 2. Local Supabase stack

Install and authenticate the Supabase CLI separately. From the repository root:

```bash
supabase --version
supabase start
supabase status
```

Use the local API URL and anon key printed by `supabase status` in the local environment. Keep the local database disposable. Before any reset, confirm that the CLI is targeting the local stack and that no remote project is linked.

Apply and inspect migrations locally:

```bash
supabase migration list --local
supabase db reset
supabase migration list --local
```

`supabase db reset` is destructive to the local database. Do not run it against a linked remote environment.

## 3. Auth integration matrix

Use at least three distinct test identities with separate browser contexts:
- Organization owner/admin.
- Ordinary member.
- Viewer or unrelated user with no membership.

Validate:
- Sign-up, email confirmation configuration, sign-in, sign-out and callback URL.
- Session refresh across navigation and server-rendered routes.
- Invitation acceptance with the exact invited email; reject a different email, expired token, revoked token and replay.
- Suspended membership cannot continue privileged operations.
- Viewer can read permitted organization data but cannot create or mutate protected records.
- Unrelated identity cannot enumerate another tenant's organizations, contacts, documents or files.
- No service-role client is used in user-facing request paths.

Record the test identity, operation, expected result and observed result. Do not use real personal data.

## 4. Storage integration matrix

Use actual Auth sessions and the private bucket:
- Upload an allowed file type within the configured size limit.
- Reject a disallowed MIME type, mismatched file signature and oversized upload.
- Confirm another organization member without access cannot fetch the object.
- Confirm a user from another tenant cannot list, download, overwrite or delete it.
- Confirm a document download is issued only after server-side authorization.
- Confirm a registered document version maps to the exact tenant/document storage path.
- Verify signed URLs expire and are not exposed in persistent logs.

The database fixture does not exercise the real Storage HTTP API. These checks must run against the isolated Supabase stack.

The isolated Supabase smoke test also exercises contract governance and reminders using separate owner/manager sessions plus the local service-role key: manager-submitted approval, independent owner decision, recipient-scoped notifications, scheduled reminder generation, idempotent retry and notification acknowledgement. The service-role key is read only from the disposable local CLI environment and is never exposed to browser clients.

## 5. Financial and tenant integration matrix

Repeat a focused subset through PostgREST using authenticated user tokens:
- Create a quote and invoice through the intended RPC.
- Verify database-calculated totals and server-generated document numbers.
- Attempt direct writes to aggregate totals and private sequence tables; expect denial.
- Post a payment, issue a credit note and record a refund.
- Verify the invoice's net receivable, net cash and derived status after each operation.
- Attempt cross-tenant foreign-key references and direct status regressions; expect denial.
- Repeat the payment/refund race at the database test layer; the current CI concurrency suite remains the primary deterministic race test.

Do not expose database service credentials to browser tests. Use user-scoped anon-key clients and authenticated sessions for RLS verification.

## 6. Evidence and release gate

For each run, record:
- Supabase CLI version and local/test project identifier (never credentials).
- Migration list before and after.
- Test identities by synthetic label, not email address.
- Expected versus observed outcomes for Auth, RLS and Storage.
- Application commit SHA and test date.
- Failures and follow-up issue references.

Release remains blocked until the isolated Auth, PostgREST/RLS and Storage checks pass, secrets handling is reviewed, and a separate production deployment/migration plan is approved. This runbook does not authorize production changes.

## Current known limits

- No real Supabase project has been connected by this change.
- No remote migration has been applied.
- The existing PostgreSQL fixture is not equivalent to Supabase Auth, PostgREST or Storage.
- Antivirus scanning, orphan-object cleanup and production observability remain separate release concerns.
