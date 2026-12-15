# PACTORA — Integration and dependency control map

**Audit date:** 15 December 2026  
**Purpose:** prevent duplicate implementations, conflicting migrations and false completion claims while multiple AI contributors work in parallel.

## Repository truth

- The full A–Z functional blueprint is already proposed separately in PR #39. This PR deliberately contains only the integration/dependency map to avoid competing copies of that document.

- `main` is not the application integration branch yet; PR #1 contains the operational foundation and remains open.
- Open PRs are not merged functionality. CI green on a branch is not production acceptance.
- Do not merge, deploy, apply live migrations or rewrite shared branch history without explicit owner authorization.

## Active dependency graph

```text
main
└── PR #1 foundation/pactora-platform-foundation
    ├── PR #3 expense-operations-ui (compare with expense UI already in #1)
    ├── PR #4 → #5 → #6 → #7 → #8 billing chain
    │   └── PR #9 brand system
    │       └── PR #10 Link Preview
    ├── PR #34 glass landing + auth callback (parallel on #1; reconcile with #9)
    └── Pactora Sign foundation branches (#12/#13/#14)
        ├── drawing/import/private asset library (#16/#17/#18/#23/#25/#26)
        ├── PDF placement/evidence/finalization (#20/#21/#22/#24/#27/#29/#33/#36)
        │   ├── PR #35 cancellation/expiry (separate dependency path)
        │   ├── PR #37 public integrity verification
        │   └── PR #38 ordered multi-signer workflow
        └── PR #32 workspace navigation
```

The graph is a review aid, not an instruction to merge all branches in this exact sequence. Confirm each PR's actual base SHA and changed files immediately before integration.

## Critical conflicts to resolve

| Conflict | Evidence | Required resolution |
|---|---|---|
| Migration version collision (resolved in current heads) | #37 retains `20261215000800_signature_public_verification.sql`; #38 now uses `20261215000900_enforce_signature_signing_order.sql` | Unique versions are now visible in the current PR file lists; verify both are preserved in the combined migration chain and static checks |
| Stale child branches | #37/#38 based on editor SHA `c1d2bf0`; #36 advanced after that | Incorporate current #36 fixes safely; no force-push |
| Shared editor file | #37 and #38 both modify `signature-placement-editor.tsx` | Merge worker typing and rotation preview without dropping either |
| Duplicate PDF.js declarations | #36 has `pdfjs-dist.d.ts`; #37 adds `pdfjs-dist-build.d.ts` | Retain one canonical declaration strategy |
| Shared product documentation | #37/#38 both modify `electronic-signatures.md` | Combine the full lifecycle and state transitions |
| Brand branch overlap | #9 and #34 both affect theme/global style surfaces | Reconcile tokens, light/dark themes and glass controls in one canonical design system |
| Expense UI overlap | #1 includes expense routes; #3 adds expense routes separately | Compare route/action/schema diffs and keep one coherent flow |

## Verification snapshot

- PR #1 foundation head `708d28d`: Build/quality and Supabase Auth/RLS/Storage checks passed.
- PR #34 head `f6b9fc0`: Build/quality and Supabase Auth/RLS/Storage checks passed.
- PR #36 current head `753240c`; latest CI runs `49632747379` and `49632733988` are in progress.
- PR #37 current head `9e64001`; latest CI run `49632751196` is in progress.
- PR #38 current head `c34f57d`; latest CI runs `49632766976` and `49632759386` are in progress. Its signing-order migration is now version `20261215000900`.
- Earlier CI attempts exposed two integration-contract issues: ESLint scanned the generated third-party `public/pdf.worker.min.mjs` and raised `no-this-alias` errors; PR #36, #37 and #38 now include an ESLint ignore for that generated worker. An earlier #38 migration-check run also expected only the `pdfjs-dist/build/pdf.mjs` import; its current checker accepts both supported module entry forms.
- The latest runs must confirm these fixes. No green result is established on the current heads.
- PR #37 and #38 remain diverged from the latest PR #36 branch: each comparison reports 6 commits behind and separate commits ahead. They still need a reviewed dependency synchronization before consolidation.
- Earlier Sign blocks #27, #29 and #33 had green CI on their recorded heads. Their dependency stack is still unmerged.

## Product-design completion boundary

The A–Z functional blueprint specifies the target platform, including personal and organization spaces, CRM, documents, commercial workflows, expenses, treasury, contracts, Sign, stamps, verification, external portals, notifications, automation, AI, Link Preview, billing, API/webhooks, analytics, security, navigation and cross-module journeys.

The following are still designed targets or partial work, not shipped capabilities:
- personal workspace lifecycle and independent personal vault;
- full stamp/seal visual designer and governance;
- issuer/institution onboarding and trust framework;
- customer/supplier external portals;
- email/SMS/WhatsApp delivery and delivery receipts;
- user-configurable automation/task builder;
- governed AI assistant and retrieval over authorized records;
- API keys, OAuth grants, webhook subscriptions and developer portal;
- cross-domain analytics and export;
- bank statement import and formal reconciliation sessions;
- live billing provider, checkout, signed webhooks and dunning;
- operational admin/support console, backups/restore, monitoring and incident response.

## Definition of a completed design block

For every module, specify users, screens, records, state machine, business rules, permissions, tenant boundaries, validation, failure states, audit events, notifications, exports, integrations, responsive/accessibility behavior, analytics, retention, acceptance criteria and release gates.

Designing the full product does not mean postponing targeted tests during implementation. Focused checks protect the work as it is built; full browser/security/release validation remains a separate final wave.


## Live audit delta — 15 December 2026, 19:52 UTC

- The duplicate migration version was corrected in PR #38: sequential signing now uses `20261215000900`, while public verification remains `20261215000800`. The original conflict is therefore resolved in the latest file lists, subject to checking the final combined migration chain.
- Current observed heads: #36 `77474a2`, #37 `9903d84`, #38 `bbb9102`.
- Their latest GitHub Actions runs were still in progress when checked. No green result is claimed for these heads.
- #37 and #38 are still behind/diverged from the latest #36 branch. Their PR base SHA remains the older editor revision; synchronize dependencies before merging.
- PR #39 now carries the A–Z functional blueprint on the glass/auth branch. PR #40 intentionally carries only this integration map on the agent-instructions branch to avoid duplicating the blueprint file.


## Live audit delta — 15 December 2026, 19:54 UTC

The parallel Sign contributors are actively updating the three branches. The latest heads observed are #36 `753240c`, #37 `9e64001` and #38 `c34f57d`. The generated PDF.js worker is now excluded from ESLint on all three branches, and the #38 static migration contract accepts both PDF.js import forms. The current CI runs listed above remain in progress. Migration versions are unique in the latest file lists (#37 = `20261215000800`, #38 = `20261215000900`). The remaining structural blocker is branch ancestry: #37 and #38 are still six commits behind and diverged from #36, so the final combined stack must be synchronized and reviewed before merge.


## Live audit delta — 15 December 2026, 20:06 UTC

- PR #36 head `753240c`: GitHub Actions CI completed successfully (run `49632747379`). This confirms the CI workflow on that exact commit only; browser E2E, real Supabase staging and security review are still separate.
- PR #37 head `9e64001`: no pull-request workflow run was returned for that exact head. Do not infer pass or failure.
- PR #38 head `c34c5e3`: CI run `49634842563` is pending. Do not infer pass or failure.
- Fresh comparisons against the current #36 branch show #37 is **21 commits ahead and 6 behind**, and #38 is **46 commits ahead and 6 behind**; both are genuinely diverged from merge base `c1d2bf0`. Both change shared files `signature-placement-editor.tsx`, `electronic-signatures.md`, `eslint.config.mjs`, `scripts/check-migrations.mjs` and `scripts/db-integration/signatures.sql`. #37 adds a second PDF.js ambient declaration file while #36 already has its own declaration; resolve to one canonical type declaration before integration.
- The #38 branch now includes migration `20261215000900_enforce_signature_signing_order.sql` and a further `20261215001000_enforce_signature_placement_readiness.sql`. Preserve ordering and verify the complete migration chain after dependency synchronization.
- PR #42 adds `docs/product/PACTORA_AUTOMATION_AND_DELIVERY_SPEC.md` (416 lines) on top of PR #39's functional blueprint. It defines event/outbox contracts, notification delivery, email/SMS/WhatsApp consent and receipts, task lifecycle, automation rules, idempotency, retries, dead-letter handling, tenant security and acceptance criteria. It is documentation only; no application implementation is claimed. PR #42 is open/draft and currently reports mergeable after GitHub recalculation.
