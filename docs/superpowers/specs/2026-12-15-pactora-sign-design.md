# Pactora Sign — Design

## Intent
Add a first-party electronic-signature domain so an organization can prepare a fixed document version, designate internal and external signers, and preserve evidence of the signing workflow. Internal contract approval is not a counterparty signature.

## Goals
- Support authenticated organization members and external recipients without Pactora accounts.
- Bind every request to one immutable, tenant-scoped document version and its SHA-256 digest.
- Store only SHA-256 digests of external invitation tokens; never persist raw bearer tokens.
- Preserve append-only, tenant-bound events.
- Keep future provider integrations behind a provider-neutral domain model.
- Enforce authorization in PostgreSQL, not only in UI code.

## Non-goals for the foundation
No claim of qualified/advanced signature, universal enforceability, identity proofing, OTP delivery, qualified trust services, provider integration, browser PDF editing, or treating a drawn image alone as proof of identity or intent.

## Approaches
1. Native-only: lowest initial complexity, but makes later trust-provider integration invasive.
2. Provider-only: delegates trust services, but adds cost and dependency before validation.
3. Hybrid provider-neutral core (selected): Pactora owns requests, signers, document snapshots, invitations, lifecycle and evidence; adapters can later connect trust providers. This preserves product control without claiming Pactora is itself a qualified trust service.

## Foundation architecture
- signature_requests: organization-scoped envelope tied to a document and registered version, including immutable SHA-256 snapshot.
- signature_signers: ordered internal members or external email recipients. External invitation digests are SHA-256 only.
- signature_events: append-only event stream; no client-side insert/update/delete.
- A manager-only SECURITY DEFINER RPC creates request and signers atomically after validating tenant, active document, version ownership, checksum, signer count, unique order and internal membership.
- Direct authenticated writes are revoked. RLS limits dossier reads to organization managers.
- Later slices add secure invitation delivery, one-time token redemption, consent, captured signature assets, final PDF, validation dossier and provider adapters.

## Evidence model
The design follows technology-neutral reliability principles: identify the signatory, record intent, link the act to the exact data signed, and make later alterations detectable. SHA-256 proves integrity, not identity and not legal validity. Legal assurance depends on jurisdiction, document type, identity assurance and trust services.

## Security and privacy
- Tenant composite foreign keys prevent cross-organization references.
- Raw invitation tokens are generated server-side and delivered once; only their digest is stored.
- Tokens must be high entropy, single-use, expiring and revocable in the invitation slice.
- Signature payloads and documents remain in private storage; never store raw document bytes or base64 signatures in database rows.
- Audit metadata must not contain raw tokens, signature strokes, document contents or unnecessary personal data.
- Request and event history are immutable; corrections use new events/records.

## Product language
Use “signature électronique” with a clear assurance-level label. Never call the native baseline “signature qualifiée” or promise universal legal validity. A qualified-signature option must use an appropriate qualified trust-service provider.
