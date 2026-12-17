# Pactora Institutional Verification

## Product boundary

This module collects an organization's self-declared legal identity and provides a controlled review lifecycle. A submitted profile is **not verified**. Pactora must not claim KYC/KYB assurance, legal validity, identity proof or external certification unless a trusted review integration supplies verifiable evidence.

## Current release

- Owner/admin-only editing and submission; profile and review history remain organization-scoped through RLS.
- Legal name, entity type, registration country, registration number, optional tax identifier, registered address, official contact details and HTTPS website.
- Database-enforced profile validation and append-only event history.
- Submitted profiles are locked. A needs_information decision returns the profile to an editable correction state; the organization must submit it again before another review.
- The organization settings page displays a localized, tenant-scoped timeline of the latest 20 lifecycle events without exposing provider subjects, evidence digests or raw identity documents.
- submitted, verified and rejected profiles cannot be edited directly. A separate amendment workflow is required for terminal decisions.
- Client roles cannot set review status, reviewer timestamps, review references, provider identifiers or evidence digests.
- A database mutation guard also blocks direct service-role table writes; status decisions must pass through the dedicated SECURITY DEFINER review RPC.
- The review RPC is executable only by service_role. It accepts needs_information, verified or rejected decisions for a currently submitted profile, locks the row, and writes one append-only event.
- verified requires a provider key, opaque provider subject, provider verification timestamp at or after submission, a SHA-256 evidence digest and a unique review reference. Missing or future-dated evidence fails closed.
- Non-verified decisions require a controlled reason code and cannot attach provider attestation fields.
- Review event metadata contains only the decision reference, reason code, provider key and evidence digest; it never copies declared identity values.

## Trust lifecycle

1. draft: self-declared profile can be edited by an active owner/admin.
2. submitted: profile is locked and queued for trusted review.
3. needs_information: a trusted reviewer requests a correction with a controlled reason; an owner/admin can edit and resubmit.
4. verified: a trusted service records a provider-backed attestation. This status cannot be self-assigned or directly downgraded.
5. rejected: a trusted reviewer rejects the submitted profile with a controlled reason. Reopening requires a future amendment/reconsideration workflow.

The service-role RPC is a database trust boundary, not a provider integration by itself. No KYC/KYB provider callback, reviewer console, external registry lookup or evidence upload is enabled by this migration.

## Provider-neutral adapter contract

A future provider adapter must normalize to:
- provider key, opaque provider subject, decision and checked-at timestamp;
- stable provider event/reference ID and idempotency key;
- cryptographic signature verification result and digest of the verified evidence;
- normalized claims with source and confidence, never raw identity documents in audit metadata;
- explicit failure states: timeout, unavailable, mismatch, manual review and revoked.

Provider callbacks must verify cryptographic signatures against server-held secrets, enforce timestamp/replay windows, deduplicate provider event IDs, bind the subject to the exact organization and submitted profile version, and call the service-role review RPC only after validation. No callback may promote a profile based only on an unsigned client request.

## Data protection and limitations

- Sensitive registration/tax identifiers are readable only through the organization-scoped RLS policy; only owner/admin can edit through the save RPC.
- Review events are append-only. Audit metadata records decisions and field names, not raw identifier values or document contents.
- The current version does not accept identity-document uploads, contact government registries, query a KYC/KYB provider, issue an external certificate or provide a reviewer dashboard.
- Provider secrets, retention schedule, lawful basis/consent, cross-border transfer assessment, data-subject request handling and human-review operations remain release gates before production activation.
- submitted means only that an organization sent its self-declared profile to Pactora's trusted review workflow.