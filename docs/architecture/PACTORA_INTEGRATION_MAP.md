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
| Duplicate migration version | #37 and #38 both add version `20261215000800` | Renumber one migration uniquely; update static migration checks and SQL integration suite |
| Stale child branches | #37/#38 based on editor SHA `c1d2bf0`; #36 advanced after that | Incorporate current #36 fixes safely; no force-push |
| Shared editor file | #37 and #38 both modify `signature-placement-editor.tsx` | Merge worker typing and rotation preview without dropping either |
| Duplicate PDF.js declarations | #36 has `pdfjs-dist.d.ts`; #37 adds `pdfjs-dist-build.d.ts` | Retain one canonical declaration strategy |
| Shared product documentation | #37/#38 both modify `electronic-signatures.md` | Combine the full lifecycle and state transitions |
| Brand branch overlap | #9 and #34 both affect theme/global style surfaces | Reconcile tokens, light/dark themes and glass controls in one canonical design system |
| Expense UI overlap | #1 includes expense routes; #3 adds expense routes separately | Compare route/action/schema diffs and keep one coherent flow |

## Verification snapshot

- PR #1 foundation head `708d28d`: Build/quality and Supabase Auth/RLS/Storage checks passed.
- PR #34 head `f6b9fc0`: Build/quality and Supabase Auth/RLS/Storage checks passed.
- PR #36 head `741fc92`: TypeScript failed because PDF.js `GlobalWorkerOptions` was not exposed by the module declaration. A targeted fix is now committed as `f51a826`; its CI result is pending.
- PR #37 current head `993d486`: no check runs returned at audit time.
- PR #38 head `c2c73f4`: prior Build/quality run failed on the older editor typing; a newer run was queued at audit time. No green result is established.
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
