# PACTORA — instructions for coding agents

## Product objective
Build a production-oriented, multi-tenant operations SaaS for organizations and individuals, with connected document, commercial, treasury, agreement, signature, verification and automation workflows. Optimize for complete user outcomes, not code volume or isolated technical layers.

## Repository facts
- Stack: Next.js 15, React 19, TypeScript, Supabase/PostgreSQL.
- Package manager: npm. Node.js >=20.11.
- Commands: `npm run dev`, `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:db`, `npm run test:supabase:local`, `npm run build`.
- Read `docs/product/PACTORA_MASTER_BRIEF.md`, `docs/product/PACTORA_FUNCTIONAL_BLUEPRINT.md` and the migrations/actions/components that implement the requested workflow before editing.
- Treat the database and server-side authorization as the security boundary. Never trust a client-supplied organization ID for authorization.

## Product design-first rule
Before implementing a new domain or extending an existing one, read `docs/product/PACTORA_FUNCTIONAL_BLUEPRINT.md` and audit all open PRs, branches, migrations, routes and screens that may already contain the work. First complete the domain's functional design: actors, entry points, full user journeys, data model, permissions, state transitions, validations, error/empty/loading states, integrations, audit, responsive/accessibility behavior and acceptance criteria. Do not start a duplicate implementation or stop after adding an isolated schema, endpoint or screen. Deliver one coherent end-to-end domain slice at a time. Tests and security checks remain part of implementation; the instruction to design the whole product before a separate release-validation phase is not permission to write unverified behavior.

## Delivery rules
1. **Ship vertical slices.** A feature is not delivered when only its schema, API, tests or static UI exists. Connect the user entry point, server behavior, persistence, authorization, feedback/error states and the relevant tests.
2. **Prioritize product value.** Prefer a complete workflow a user can actually perform over another general-purpose foundation, speculative abstraction or documentation-only improvement.
3. **Use test-first development for behavior.** Write a focused test, observe the expected failure, implement the smallest correct change, then observe it pass. For database behavior, use PostgreSQL integration tests with realistic roles and tenant boundaries.
4. **Investigate failures at their source.** Read the failing assertion and trace the data path before editing. Do not change a test merely to make it green unless the test itself is demonstrably wrong; record why.
5. **Avoid unnecessary process.** Do not create a new branch or PR for every small step. Keep one active branch for one coherent vertical slice; group related commits. Avoid long chains of stacked PRs. Do not poll CI repeatedly while it runs; continue useful independent work and inspect the completed run once.
6. **Preserve user control.** Never merge into `main`, deploy, publish, change production data or rotate credentials without explicit approval. Keep secrets out of Git.
7. **Reuse the existing stack.** Do not add dependencies or introduce parallel abstractions unless a concrete requirement justifies them.
8. **Build for real use.** Include loading, empty, success and failure states; responsive behavior; accessibility; auditability for sensitive actions; and safe retry/idempotency where relevant.

## Definition of done
A user-facing feature is complete only when:
- Its primary user journey works from the UI through server logic to persisted data and back.
- Authorization and cross-tenant isolation are tested.
- Important invalid, duplicate, expired and failure paths are handled.
- Relevant unit and integration tests pass; typecheck, lint and production build pass on the exact head being reported.
- The user-visible result and known limitations are described accurately.

A passing CI run does not by itself prove that the feature is usable end-to-end. A diff or open PR does not mean the feature is integrated into `main`.

## Progress reporting
Never invent an overall percentage. Report these separately:
- **Implemented on branch:** code exists in the active feature branch.
- **Integrated:** code is present on `main` (only after an approved merge).
- **Automated validation:** checks passing on the exact reported commit.
- **End-to-end verified:** the complete user journey was exercised.
- **Production-ready:** operational, security, provider, legal and deployment gates are satisfied.

When a percentage is requested, calculate it from an explicit product acceptance checklist and disclose the denominator. Do not count tests, migrations, files or PRs as user-facing feature completion by themselves.

## Working style
Be autonomous on reversible implementation decisions when the request and product context are clear. Ask only when a missing decision materially changes the product. Keep progress narration brief. Spend the majority of effort implementing and connecting useful product behavior, not repeatedly describing plans or checking the same status.
