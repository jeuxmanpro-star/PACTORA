# Pactora Sign — electronic signatures

Pactora Sign introduces a signing workflow distinct from the internal four-eyes contract approval process.

## First foundation release
A manager creates a signature request against an active document and one exact registered version. The version must have a SHA-256 checksum. The request may include up to ten ordered signers:
- Internal signer: an active member of the same organization, matched to the member's verified account email.
- External signer: a named email recipient without a Pactora account. The database stores only the SHA-256 digest of the invitation token, never the bearer token.

Requests, signers and event history are organization-scoped. Creation is atomic. The event journal is append-only. Direct client writes are denied.

## What this release does not yet do
This foundation does not yet send invitations, redeem external links, capture consent, store signature images, generate a final signed PDF or export a proof dossier. Those are subsequent implementation slices. A request record is not evidence that a signer has signed.

## Assurance and legal status
A drawn or typed mark is not, by itself, identity proof. A reliable signing process must connect the signatory, their intent and the exact data signed, and make later alteration detectable. The baseline native flow is an electronic-signature workflow with evidence; it is not represented as a qualified electronic signature. Qualified services and jurisdiction-specific legal analysis require an appropriate trust-service provider and separate validation.

## External invitation lifecycle (database release)
The public invitation response RPC accepts a bearer token only for the duration of the call and hashes it server-side before lookup. A token is unique to one external signer and becomes non-actionable after that signer signs or declines. Opening an invitation records a view event. Signing requires affirmative consent, a typed name matching the invited signer, and completion of all earlier signing-order steps. The signer decision, consent version and document checksum are recorded in the append-only event stream; the request becomes completed only after every signer has signed. A decline closes the request.

This slice establishes the database state machine, not the complete public signing experience. It does not yet deliver email, expose a document download URL, render a signer page, or produce the final signed PDF and evidence dossier. The typed-name method is an electronic signature workflow with recorded evidence, not a claim of qualified signature status.
