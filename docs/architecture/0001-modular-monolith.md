# ADR 0001 — Modular monolith as the initial architecture

- Status: Accepted
- Date: 2026-12-13

## Context

PACTORA spans documents, commercial operations, agreements, signatures, identity, automation and personal workspaces. Splitting these capabilities into independently deployed services before domain boundaries and operational loads are understood would increase deployment, observability and security complexity.

## Decision

Start with a TypeScript modular monolith using the Next.js App Router. Keep domain code separated by bounded context and expose integrations through explicit provider interfaces. Extract services only when measured scaling, isolation or compliance requirements justify it.

Initial bounded contexts:

- Identity and organizations
- Document management
- CRM and commercial operations
- Agreements and obligations
- Signature orchestration
- Payments and reconciliation
- Automation and AI
- Audit and verification

## Consequences

- One deployable application and one primary relational database reduce early operational overhead.
- Domain boundaries must be enforced in code review; cross-domain database access must not become uncontrolled.
- Background work will be introduced through a durable job mechanism when workflows require it.
- Sensitive integrations remain server-side and secrets never enter browser bundles.
