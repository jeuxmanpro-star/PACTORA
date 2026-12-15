# Pactora Sign Foundation Implementation Plan

> For agentic workers: use superpowers:executing-plans task-by-task.

**Goal:** Add a tenant-isolated, auditable database foundation for Pactora electronic-signature requests and ordered signers.

**Architecture:** PostgreSQL owns the signing envelope, signer identities, tenant constraints and append-only events. A manager-only SECURITY DEFINER RPC atomically creates requests from registered document versions; raw invitation tokens never enter the database.

**Tech Stack:** Supabase PostgreSQL, SQL migrations, existing database integration harness.

**Spec:** docs/superpowers/specs/2026-12-15-pactora-sign-design.md

## Global Constraints
- Preserve main; work only on feature/pactora-sign-foundation-v1.
- No production migration, merge or deployment.
- All signature records are tenant-bound.
- Raw external invitation tokens must never be persisted.
- Signature event history is append-only.
- A request must bind to a registered document version with a SHA-256 digest.
- Native baseline must not be described as a qualified electronic signature.

## Review Focus
- A member from another organization is rejected as an internal signer.
- A document version from another organization or another document is rejected.
- Missing or malformed SHA-256 digests are rejected.
- Duplicate signer order, duplicate identity and excessive signer counts are rejected.
- Authenticated users cannot forge signer, request or event rows through direct writes.

### Task 1: Database contract tests
Files: create scripts/db-integration/signatures.sql; modify scripts/test-database.sh; modify scripts/check-migrations.mjs.
- [ ] Write SQL assertions for atomic creation, checksum binding, internal/external signer validation, manager-only reads and denied direct writes.
- [ ] Run database workflow and confirm the new contract fails because schema/RPC is absent.
- [ ] Add the suite to the database runner and migration-contract checker.

### Task 2: Signing envelope migration
File: create supabase/migrations/20261215000200_pactora_sign_foundation.sql.
- [ ] Create signature_requests, signature_signers and signature_events with tenant composite keys, document/version binding, SHA-256 constraints, ordered signer constraints and token-digest storage.
- [ ] Add RLS, explicit grants, immutable event trigger and atomic manager-only request RPC.
- [ ] Run migration checker and complete database integration suite.

### Task 3: Product contract documentation
Files: create docs/product/electronic-signatures.md; update docs/product/contracts-and-obligations.md.
- [ ] Document the distinction between internal approval and external signature.
- [ ] Document assurance limits and next delivery boundary.
- [ ] Verify migration and integration CI on the feature branch.
