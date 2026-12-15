# Pactora Institutional Verification

## Product boundary
This module collects an organization's self-declared legal identity and prepares a controlled verification workflow. A submitted profile is **not verified**. No KYC/KYB result, identity assurance, legal validity or provider attestation is claimed until an authenticated reviewer/provider integration is implemented and its evidence is recorded.

## Current release
- Owner/admin-only editing and submission; all active organization members may read the profile.
- Legal name, entity type, registration country, registration number, optional tax identifier, registered address, official contact details and HTTPS website.
- Database-enforced profile validation and append-only event history.
- Submitted profiles are locked against direct edits. The amendment workflow is deliberately separate.
- Only the authenticated user can submit; client-side callers cannot set `verified`, `rejected`, provider identifiers, reviewer timestamps or evidence digests.
- The UI explicitly distinguishes draft, submitted and verified states.

## Trust lifecycle
1. Draft: self-declared profile can be edited by owner/admin.
2. Submitted: profile is locked and an audit event is written.
3. Needs information: future authorized reviewer requests a specific correction; a new version/amendment is required.
4. Verified / rejected: future platform reviewer or authenticated provider callback changes the state with an immutable evidence record.

## Provider-neutral adapter contract (next implementation gate)
Each provider adapter must normalize to:
- `provider_key`, `provider_subject`, `decision`, `checked_at`, `assurance_level`
- stable provider event ID and idempotency key
- signature verification result and verified raw-payload digest
- normalized claims with source and confidence, never raw identity documents in audit metadata
- explicit failure states: timeout, unavailable, mismatch, manual_review, revoked

Provider callbacks must verify cryptographic signatures against server-held secrets, enforce timestamp/replay windows, deduplicate provider event IDs, bind the subject to the exact organization and submitted profile version, and write append-only events. No callback may promote a profile based only on an unsigned client request.

## Data protection and limitations
- Sensitive registration/tax identifiers are restricted to organization members through RLS; only owner/admin can edit.
- Audit events record state transitions and field names, not raw identifier values.
- The current version does not accept identity-document uploads, does not contact government registries, does not query a KYC/KYB provider, and does not issue an external certificate.
- Provider secrets, retention schedule, lawful basis/consent, cross-border transfer assessment, data-subject request handling and human-review operations are release gates before production activation.
- The submitted status means only that an organization sent its self-declared profile to Pactora's future verification workflow.
