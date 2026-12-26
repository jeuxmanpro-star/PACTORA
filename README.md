# PACTORA

**ONE PLATFORM. EVERY OPERATION.**

PACTORA is a multi-tenant business and personal operations platform designed to connect documents, commercial workflows, agreements, signatures, payments, verification and automation in one auditable workspace.

## Product direction

PACTORA is being built as a production-oriented platform, not a static demo. Its initial engineering priorities are:

1. Secure identity, organizations, memberships and role-based access.
2. A reliable document foundation: metadata, versions, private storage references and audit history.
3. Commercial workflows: customers, quotes, invoices and payment records.
4. Agreement and obligation tracking.
5. Signature workflows with evidence and jurisdiction-aware provider integrations.
6. Automation and AI assistance under explicit human control.

## Engineering principles

- Tenant isolation is enforced server-side; client-supplied tenant identifiers are never trusted for authorization.
- Private files remain private by default.
- Every sensitive mutation is attributable and auditable.
- Financial and signature states are explicit, validated transitions.
- External integrations are isolated behind provider interfaces.
- No secrets, production credentials or personal data are committed to this repository.

## Current status

The application stack and substantial product domains are present on `main` (Next.js 15 App Router, React 19, TypeScript, Supabase/PostgreSQL with RLS, private Storage buckets and SQL RPCs, and 175+ ordered migrations). Product status and scope notes are maintained under `docs/product/`, `docs/security/` and `docs/architecture/`; follow `AGENTS.md` rather than assuming an open pull request is integrated into `main`.

Historically, many parallel feature branches were stacked as draft PRs. Some were superseded by work later committed directly to `main`. Audit branches, PR bases, migrations and recent CI runs before reusing or merging an older branch.

## Development

Requirements: Node.js 22 LTS (minimum 20.11), npm and a PostgreSQL 16 database for database integration tests (or the Supabase CLI for local Supabase Auth/RLS/Storage smoke tests).

```bash
npm install --legacy-peer-deps
cp .env.example .env.local # fill NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY
npm run dev
```

Quality checks used by `.github/workflows/ci.yml`:

- `node scripts/check-migrations.mjs` — migration filenames, SQL delimiters, SECURITY DEFINER `search_path` and domain security contracts.
- `npm run test:db` — applies every migration in filename order to an isolated PostgreSQL database and runs security, RLS and concurrency suites (`PGHOST`, `PGPORT`, `PGUSER`, `PGPASSWORD`, `PGDATABASE`).
- `npm run typecheck`, `npm run lint`, `npm test`, `npm run build`.
- `npm run test:browser` — public browser and accessibility checks with Playwright (`CHROMIUM_PATH` overrides the browser binary).
- `npm run test:supabase:local` — isolated Supabase CLI stack smoke tests for Auth, RLS and private Storage.

Rules for branches, vertical slices, security boundaries, definition of done and progress reporting are defined in `AGENTS.md`. Never merge to `main`, deploy to production, apply migrations to production or rotate credentials without explicit owner approval.
