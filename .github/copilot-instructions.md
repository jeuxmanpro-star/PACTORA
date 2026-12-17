# Copilot instructions — PACTORA

Before coding, read `AGENTS.md` and `docs/product/PACTORA_MASTER_BRIEF.md`.

PACTORA is a multi-tenant professional and personal operations SaaS, not a narrow invoicing app or an AI demo. The product scope includes identity/workspaces, CRM, document generation and storage, quotes/invoices/credit notes/receipts, payments and reconciliation, Pactora Sign, signature assets, stamps/seals, contracts/obligations, verification, automation/AI, Link Preview, SaaS administration and monetization.

Work autonomously across the codebase. Inspect the actual repository, migrations, tests, open PRs and branch dependencies before implementing. Prefer complete vertical slices with tests over superficial scaffolding. Do not duplicate features already implemented on unmerged branches.

Never commit to or push directly to `main`; use a dedicated branch and draft PR. Never merge or deploy production without explicit authorization. Preserve tenant isolation, server-side authorization, RLS, private storage, append-only audit evidence, financial state invariants, consent and document integrity. Never expose secrets or private data. Require human confirmation for AI actions with financial, legal, destructive or publication impact.

Visual direction: premium, usable liquid glass inspired by the references in the master brief. Build intentional light and dark themes. Use neutral white/charcoal foundations and derive exact accent colors from the actual Pactora logo in the repository. Avoid bright cyan, generic blue-violet AI styling and dominant purple backgrounds. Use glass effects subtly; accessibility, contrast, responsiveness and performance are mandatory.

Run the relevant checks and report only verified results. Do not weaken tests to make CI green. Explain architecture choices, remaining risks and dependencies in each PR.
