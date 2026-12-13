# PACTORA

**ONE PLATFORM. EVERY OPERATION.**

PACTORA is a multi-tenant business and personal operations platform connecting documents, commercial workflows, agreements, signatures, payments, verification and automation in one auditable workspace.

## Product direction

The platform is being built around a shared workspace and a reliable record of business activity:

1. Identity, organizations, memberships and role-based access.
2. Documents, private files, versions and audit history.
3. Customers, quotes, invoices and payment records.
4. Contracts, obligations, deadlines, deliverables and evidence.
5. Signature workflows with jurisdiction-aware provider integrations.
6. Automation and AI assistance under explicit human control.

## Engineering principles

- Tenant isolation is enforced server-side; a browser-supplied tenant ID is never proof of authorization.
- Private files remain private by default.
- Sensitive mutations are attributable and auditable.
- Financial and signature states are explicit, validated transitions.
- External integrations are isolated behind provider interfaces.
- No secrets, production credentials or personal data are committed to this repository.

## Current implementation

- Next.js App Router + TypeScript application shell.
- Initial modular-monolith and tenant-isolation architecture decisions.
- Supabase/PostgreSQL workspace schema for profiles, organizations, memberships and audit events.
- Initial organization-creation RPC and row-level security policies.
- CI workflow for typechecking, linting and unit tests.

This is an early engineering foundation, not a production-ready SaaS release. Authentication screens, operational modules, provider integrations, deployment configuration and end-to-end security validation remain to be implemented.

## Local development

See [docs/development/setup.md](docs/development/setup.md).

## Project documentation

- [Initial product scope](docs/product/initial-scope.md)
- [Architecture decisions](docs/architecture/)
- [Initial threat model](docs/security/threat-model.md)
