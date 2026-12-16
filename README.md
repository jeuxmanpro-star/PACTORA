# PACTORA

**ONE PLATFORM. EVERY OPERATION.**

PACTORA is a multi-tenant business and personal operations platform connecting documents, commercial workflows, agreements, signatures, payments, verification and automation in one auditable workspace.

## Product direction

The platform is built around shared workspaces and a reliable record of business activity:

1. Identity, organizations, memberships and role-based access.
2. Private documents, files, immutable versions and audit history.
3. Customers, quotes, invoices and payment records.
4. Contracts, obligations, deadlines, deliverables and evidence.
5. Signature workflows with jurisdiction-aware provider integrations.
6. Automation and AI assistance under explicit human control.

## Current implementation

- Next.js 15 / React 19 / TypeScript application with responsive French landing and workspace interfaces.
- Supabase SSR authentication: email/password sign-up/sign-in, email confirmation callback, session refresh and sign-out.
- Organization onboarding with RLS-backed membership and atomic owner creation.
- Private document vault with bounded uploads, MIME/signature checks, immutable versions and short-lived signed downloads.
- Commercial workspace with customer/supplier records, multi-line quote/invoice drafts, database-calculated totals, document issuance and invoice payment recording.
- Append-only audit events for organization, document, contact, status and payment events.
- Treasury accounts for cash, bank, Mobile Money and other cash-equivalent holdings; account-attributed receipts, refunds and supplier payments; historical movement attribution; immutable internal transfers; derived per-account balances.
- Contract and obligation register with annual numbering, lifecycle controls, deadlines, evidence metadata and immutable event history.
- Currency-aware amount formatting, print/save-as-PDF layout, Zod validation and unit tests.
- GitHub Actions checks for migration safety, TypeScript, lint, unit tests, production build, PostgreSQL security integration and a disposable Supabase Auth/RLS/Storage smoke test.
- Safe link previews with SSRF-resistant fetches, an organization-scoped cache, per-user quota and scheduled retention cleanup.
- Installable PWA with a privacy-first service worker, a generic offline fallback and bounded caching of public/static assets only; private workspace pages, APIs and documents are never cached.

## Offline behavior

PACTORA can be installed as a web app on supported browsers. When the network drops, the public home page may remain available and private navigation displays a generic offline screen. Business records, documents and mutations are not available offline and are never queued for later submission. See [offline resilience](docs/product/offline-resilience.md).

## Important status

The feature work currently lives on `foundation/pactora-platform-foundation` and is proposed in [PR #1](https://github.com/jeuxmanpro-star/PACTORA/pull/1). The `main` branch has not been changed.

This branch contains usable application flows when connected to a correctly configured Supabase project. It is **not yet a production-ready SaaS**. Migrations have not been applied to a live project; PostgreSQL/Storage integration tests, end-to-end tests, malware scanning, PDF legal validation, monitoring, backups and deployment remain release gates.

## Local development

See [docs/development/setup.md](docs/development/setup.md).

## Project documentation

- [Initial product scope](docs/product/initial-scope.md)
- [Commercial domain](docs/product/commercial-domain.md)
- [Documents domain](docs/product/documents-domain.md)
- [Treasury domain](docs/product/treasury-domain.md)
- [Contracts and obligations](docs/product/contracts-and-obligations.md)
- [Authentication and workspaces](docs/security/authentication-and-workspaces.md)
- [Architecture decisions](docs/architecture/)
- [Threat model](docs/security/threat-model.md)