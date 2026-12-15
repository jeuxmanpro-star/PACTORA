# Copilot instructions — PACTORA

Before coding, read `AGENTS.md`, `docs/product/PACTORA_MASTER_BRIEF.md` and `docs/product/PACTORA_FUNCTIONAL_BLUEPRINT.md`.

PACTORA is a multi-tenant professional and personal operations SaaS. Its scope includes identity/workspaces, CRM, document creation and storage, commercial operations, expenses, treasury, contracts, Pactora Sign, stamps/seals, verification, Link Preview, notifications, automation, AI assistance, subscriptions, APIs, analytics and platform operations.

## Mandatory workflow
1. Audit the current implementation, all relevant open PRs and branches, migrations, routes, UI, tests and docs before changing a domain.
2. Complete the functional design for the entire domain first: actors, entry points, full user journeys, data model, permissions, lifecycle/state transitions, calculations, failure states, integrations, audit, responsive/accessibility behavior and acceptance criteria.
3. Do not duplicate another agent's work. Identify the canonical branch and coordinate when files overlap.
4. Implement one coherent end-to-end slice: user entry point, server action/API, persistence, authorization, feedback, failure handling and documentation.
5. Keep tests and security checks in the development loop; complete domain design does not mean postponing all validation until release.
6. Never push to or merge into `main`, deploy production or alter real data without explicit authorization.
7. Report exact branch/PR, changed user capabilities, checks actually run, remaining gaps and integration status. Never invent a global completion percentage.

## Security and product invariants
Preserve tenant isolation, server-side authorization, RLS, private storage, append-only audit evidence, financial state invariants, explicit consent and document integrity. Never expose secrets or private data. Require human confirmation for AI actions with financial, legal, destructive or publication impact.

## Visual direction
Follow the premium liquid-glass direction in the master brief: intentional light/dark modes, neutral foundations, controlled logo-derived accents, subtle depth/translucency, accessible contrast, responsive behavior and performance. Avoid bright cyan, dominant purple backgrounds and generic AI dashboard styling.