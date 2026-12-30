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

Requirements: Node.js 24 LTS, npm 10+, and Docker for the local Supabase stack.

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

## Production release prerequisites

PACTORA targets Node.js 24.x (see `package.json`). Before the first Vercel production deployment, configure these environment variables:

- `NEXT_PUBLIC_APP_URL`: the final HTTPS domain.
- `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY`: the Supabase project.
- `SUPABASE_SERVICE_ROLE_KEY`: server-only; never expose it through `NEXT_PUBLIC_*`.
- `CRON_SECRET`: a random secret of at least 32 characters (generate with `openssl rand -hex 32`).
- `WEBHOOK_ENCRYPTION_KEY`: a base64-encoded 32-byte AES-256 key (generate with `openssl rand -base64 32`).

The Vercel Cron routes authenticate with `CRON_SECRET`; webhook secret encryption and delivery require `WEBHOOK_ENCRYPTION_KEY`. Run `npm run supabase:preflight` after setting the variables. Production builds also run a fail-closed prebuild gate: they require a custom HTTPS app origin, a Supabase project distinct from `pactora-dev`, and the server-only operational secrets. Local and preview builds are not blocked by that production-only gate. Configure the purchased domain in Vercel, then update the Supabase Auth Site URL and allowed redirect URLs to the same HTTPS origin.

Supabase Auth email delivery also requires a configured SMTP provider and verified sender domain (SPF/DKIM; DMARC recommended). PACTORA does not yet have an application-level outbound email provider configured for signature invitations; those flows currently return invitation links for secure manual sharing. No production deployment or domain purchase is performed by this repository's CI.

## Offline draft scope

The sales-document form currently supports encrypted local draft storage, idle autosave, manual save, local restore/delete and explicit cloud sync/restore/delete. This is not full offline access to every workspace route. The Service Worker intentionally does not cache private workspace, API, authentication or signing responses. PowerSync is used as a local SQLite store here; a PowerSync cloud service / Sync Streams deployment is not configured.

## Project status

See `docs/status/2026-12-30-release-readiness.md` for the latest release-readiness audit, AI architecture, Supabase findings, CI state and remaining launch gates. The historical inventory and progress-estimation baseline is in `docs/status/2026-12-26-product-audit.md`.

## Product strategy and market research

See `docs/product/2026-12-30-market-benchmark-and-signature-features.md` for the competitor benchmark, open-source reuse decisions, five market-level capabilities, six PACTORA signature features and the release roadmap.
