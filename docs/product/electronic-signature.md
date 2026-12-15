# PACTORA — Native electronic signature

## Product decision

The first native workflow supports both organization members and external counterparties without a PACTORA account. Internal signers authenticate through Supabase Auth. External signers receive a cryptographically random, single-use, expiring link. The database stores only a SHA-256 digest of the token; the raw token is shown once and must never be written to logs or audit metadata.

This is an evidence-backed electronic-signature workflow. It must not be marketed as a qualified electronic signature or as automatically enforceable in every jurisdiction. Applicable legal requirements, identity assurance, certificate trust and provider accreditation require jurisdiction-specific review and, where needed, a qualified trust-service provider.

## Immutable signing subject

A signature request targets one exact registered document version, not a mutable document record. The server obtains the bytes from the private document vault and computes SHA-256 before opening the request. The request stores the document ID, version ID and expected digest. A later document revision does not silently change the signing subject.

The original file remains immutable. The completed signed artifact and proof dossier are separate generated records; the source document is never overwritten.

## Participants and access

- Internal signer: bound to an active organization membership and authenticated user ID.
- External signer: declared name and email, no organization membership required; access through a high-entropy one-time token.
- Each signer has an explicit order, status and expiry inherited from the request.
- Tokens are hashed at rest, single-use, revocable, rate-limited and compared in constant time by the application.
- No public table access is granted to the anonymous role. External access is mediated by narrowly scoped server-side operations that validate the token digest and request state.

## Signing ceremony

1. The signer opens the request and sees the exact document and organization identity.
2. The signer confirms their declared identity.
3. The signer explicitly consents to sign electronically.
4. The signer draws a signature or types their name. The submitted payload is validated and bounded.
5. The server atomically consumes the one-time access grant and records the signature, timestamp, signer identity assertion, document digest and append-only event.
6. The request advances only when its configured signers have completed their steps.

The UI must not imply that a drawn image proves civil identity. Email possession is an access factor, not a verified identity credential.

## Evidence dossier

The proof record is separate from the document and records at least:
- request and signer identifiers;
- exact document version and SHA-256 digest;
- signer identity assertion and authentication method;
- consent text/version and affirmative consent timestamp;
- signing timestamp in UTC;
- signature representation digest and protected private object reference;
- request creation, invitation, view, refusal, expiry, revocation and completion events.

Audit events are append-only. A completed signature cannot be edited or deleted through ordinary application roles. Corrections use a new request and preserve the original evidence.

## Initial implementation slices

1. Validation and cryptographic primitives: secure token generation, token digest, constant-time digest comparison, SHA-256 and bounded drawn/typed signature payloads.
2. Tenant-bound database model: requests, ordered signers, immutable signatures and events; RLS and narrowly scoped RPCs.
3. Internal and external signing routes: authenticated member flow and token-gated external flow.
4. Private evidence storage and completion dossier: signed artifact, source digest, audit timeline and verification view.
5. Concurrency, cross-tenant, replay, expiry, revocation and local Supabase integration tests.

## Explicit exclusions

The first release does not provide qualified electronic signatures, certificate-based identity verification, biometric identity proof, legal advice, SMS OTP, email delivery guarantees or a third-party trust-provider integration. It must never claim that email-only verification establishes a signer's legal identity.
