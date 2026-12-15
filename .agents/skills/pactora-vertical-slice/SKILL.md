---
name: pactora-vertical-slice
description: Use when building, extending, or repairing any PACTORA product capability. Forces end-to-end user workflows, measurable acceptance criteria, test-first implementation, and honest integration status.
---

# PACTORA vertical-slice delivery

## Purpose
Deliver a user-visible business outcome across the full stack. Do not mistake database work, isolated UI, tests, or open pull requests for a finished feature.

## Procedure

### 1. Identify the user outcome
Write one sentence describing who does what and what successful completion looks like. Read the relevant `docs/product/` brief and inspect the existing route, component, server action/API, database schema, RLS policies and tests. Do not ask the user to repeat decisions already present in the repository or project context.

### 2. Set a small, complete acceptance contract
Define 3–7 observable acceptance criteria. Include:
- the entry point and successful user journey;
- persisted state and the resulting UI;
- permission boundaries and tenant isolation;
- invalid, duplicate, expired and network/database failure behavior;
- mobile/accessibility requirements where relevant.

Do not split a feature into separate UI-only and database-only deliverables unless the dependency truly requires it. If the whole journey is too large, select the smallest useful journey that can be completed now.

### 3. Inspect before changing
Read the actual implementation and the current branch/PR relationship. Check whether the work already exists elsewhere in the repository. Reuse established patterns. Record the exact base/head and do not overwrite unrelated work.

### 4. Implement with evidence
For behavior changes, use RED → GREEN → REFACTOR:
1. Add one focused test for the expected behavior.
2. Run it and confirm it fails for the expected reason.
3. Implement the minimum production code.
4. Run the focused test and confirm it passes.
5. Refactor only while keeping the test green.

For UI flows, include the server action/API and persistence, not just a clickable mock. For Supabase, test authenticated roles, RLS, Storage policies, and cross-tenant attempts. For financial or signature workflows, preserve immutable records and explicit state transitions.

### 5. Verify proportionately
- After each logical unit, run its targeted test.
- Before handoff, run the relevant full suite once: typecheck, lint, unit tests, database integration, and production build as applicable.
- Inspect the exact CI run for the exact commit. Do not infer success from a prior commit.
- Avoid repeated polling. If CI is running, work on an independent implementation task and return to the result at a meaningful checkpoint.
- If a failure appears, read the actual failing assertion/log and trace its root cause before editing.

### 6. Review the user journey
Walk the acceptance criteria against the changed code and tests. Identify any missing connection between screen, server, database, permissions and feedback. Explicitly distinguish a working implementation from an end-to-end verified or production-ready feature.

### 7. Report delivery, not activity
Report:
- user-visible behavior now available;
- key implementation paths changed;
- exact branch and commit;
- checks actually passed/failed/pending;
- what remains before integration and production use.

Do not report LOC, file count, number of commits or number of tests as product progress. Do not claim completion because a PR was opened or CI passed. Do not inflate percentages: use a checklist denominator and separate branch implementation from main integration.
