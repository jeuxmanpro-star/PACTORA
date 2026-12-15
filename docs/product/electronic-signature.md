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


## Burkina Faso: legal boundary and trust-provider interoperability

The product must distinguish admissibility of an electronic record from the stronger statutory presumption attached to a qualified signature.

The Burkina Faso Law No. 045-2009/AN provides that:
- Article 8 recognizes electronic signatures generally, but the presumption of reliability applies when the process uses a secure electronic signature, a secure signature-creation device and a qualified certificate.
- Article 10 says a signature cannot be rejected solely because it is electronic, lacks a qualified certificate or was not created by a secure device. The statutory assimilation to a handwritten signature is reserved for a secure electronic signature linked to a qualified certificate.
- Article 34 admits an electronic writing as evidence on the same basis as paper, subject to due identification of the person from whom it originates and conditions that guarantee integrity.
- Articles 13 and 125–130 establish accreditation requirements for providers issuing qualified certificates.
- Article 15 excludes certain categories from the general electronic-form chapter, including authentic instruments, certain real-property acts, family and succession matters, and judicial proceedings.

Official references:
- Law No. 045-2009/AN, published in the Journal Officiel No. 01 of 7 January 2010: https://www.mdenp.gov.bf/fileadmin/user_upload/storages/documents/Loi_N___045-2009_portant_reglementation_des_services_de_transactions_electroniques_au_BF.pdf
- ARCEP electronic-certification and trust-service documents: https://www.arcep.bf/download-category/certification-electronique-2/
- OHADA Revised Uniform Act on General Commercial Law, Articles 82–85: https://www.wipo.int/wipolex/fr/text/490622

### FasoSign strategy

The Government announced the official launch of FasoSign on 15 September 2026 as the national electronic-signature platform for administrative acts. Its stated guarantees include authenticity, integrity and traceability. Public launch material does not itself establish a third-party developer API or commercial integration right.

PACTORA therefore must not claim that it is integrated with FasoSign, must not imitate a qualified certificate, and must not market its native workflow as a qualified signature. The architecture should keep a provider adapter boundary so that a duly accredited trust-service provider can be connected when official API documentation, authorization, service terms and technical conformance requirements are available.

The product roadmap separates:
1. PACTORA evidence-backed electronic signatures for suitable private workflows, with clear identity-assurance limits and a downloadable evidence dossier.
2. Qualified signatures through an accredited provider, only after formal provider and jurisdiction validation.
3. Public verification of document integrity and signature status without exposing private document contents or unnecessary signer personal data.

Government launch reference: https://gouvernement.gov.bf/actualites/dematerialisation-des-procedures-administratives-un-nouveau-cap-franchi-avec-fasosign/


## Proof dossier and public integrity check

For each request, the authenticated organization workspace exposes a proof view with the request state, exact source version, document SHA-256, signer order, declared identities, authentication method, consent version and timestamp, signature-payload digest, signature representation and append-only event timeline. The view is printable from the browser so an authorized user can save it as PDF without changing the source file.

A separate public verification page is deliberately minimal. It reveals only that a request is complete, the document digest, completion timestamp and number of signatures. It does not reveal signer names, e-mail addresses, signature images, the document itself or private event details. Verification succeeds only when every configured signer is marked signed and every stored signature references the exact request digest.


Internal signers are supported through authenticated Pactora accounts. The request creator selects an active organization member; the database binds the signer to that member's user ID and matching account e-mail. The signing ceremony requires an active session and the assigned signer identity, while the signature RPC checks the authenticated user against the signer record. No external bearer token is issued for an internal signer.
