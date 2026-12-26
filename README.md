# PACTORA

**ONE PLATFORM. EVERY OPERATION.**

PACTORA is a multi-tenant business and personal operations platform built around auditable documents, commercial workflows, accounting, treasury, procurement, agreements, signatures and automation.

## Product areas present in the repository

- **Workspace and identity:** authentication, organizations, memberships, team governance and tenant-scoped workspaces.
- **Commercial operations:** contacts, quotes, invoices, receivables, payments and document registers.
- **Finance:** accounting workflows, expenses, budgets, cash accounts, reconciliation and supplier credits/refunds.
- **Procurement:** supplier catalogues, purchase orders, RFQs, supplier collaboration, goods receipts and matching workflows.
- **Documents and trust:** private files, document versions, evidence timelines, public signing flows, signature delegation and verification.
- **Operations:** tasks, notifications, activity, automation and analytics.
- **Personal workspace:** private document vault and personal-finance tools.
- **Creative studios:** receipts, stamps, signatures, QR/barcodes, PDF and document tools.
- **Resilience:** offline fallback shell and encrypted local sales-draft storage with cloud-copy actions.

The presence of a module in the codebase does not, by itself, mean that every scenario is fully tested or production-ready. See the dated status report for the current verified scope and open risks.

## Engineering principles

- Tenant isolation and authorization are enforced server-side and in PostgreSQL.
- Private files remain private by default.
- Sensitive mutations have explicit validation and auditable transitions.
- Financial and signature states are controlled by server-side rules.
- External integrations remain behind provider boundaries.
- No production credentials or customer data belong in Git.

## Development

Requirements: Node.js 22 LTS, npm 10+, and Docker for the local Supabase stack.

```bash
git clone https://github.com/jeuxmanpro-star/PACTORA.git
cd PACTORA
npm install --legacy-peer-deps
cp .env.example .env.local
npm run dev
```

Set the public Supabase URL and anon key in `.env.local`. Never expose `SUPABASE_SERVICE_ROLE_KEY` through a `NEXT_PUBLIC_*` variable.

For local database, Auth and Storage testing:

```bash
npx supabase start
npm run test:supabase:local
```

**Warning:** `npm run test:supabase:local` resets the local Supabase database and reapplies migrations. Use only a disposable local/test stack.

Quality checks:

```bash
node scripts/check-migrations.mjs
npm run typecheck
npm run lint
npm test
npm run test:db
npm run test:browser
npm run build
```

`npm run test:db` expects a disposable PostgreSQL database. Browser tests require the Playwright browser dependencies described in `docs/development/setup.md`.

## Offline draft scope

The sales-document form currently supports encrypted local draft storage, idle autosave, manual save, local restore/delete and explicit cloud sync/restore/delete. This is not full offline access to every workspace route. The Service Worker intentionally does not cache private workspace, API, authentication or signing responses. PowerSync is used as a local SQLite store here; a PowerSync cloud service / Sync Streams deployment is not configured.

## Project status

See `docs/status/2026-12-26-product-audit.md` for the repository inventory, progress-estimation method, CI state and remaining release gates.
