# Pactora Sign — electronic signatures

Pactora Sign separates an electronic-signature ceremony from reusable signature graphics. A drawn or imported image is an editable visual asset; it is not proof that a particular person consented to sign a particular document.

## Request and invitation workflow

A manager creates a signature request against one active document and one exact registered version. The version must have a SHA-256 checksum. The request may include ordered signers:
- Internal signer: an active member of the same organization.
- External signer: a named recipient without a Pactora account. The database stores only the SHA-256 digest of the invitation token, never the bearer token.

The current workspace supports request creation and status listing. External invitations resolve only while valid and actionable. The public resolver exposes the document title, signer metadata and version digest, but not private Storage coordinates. A server-only route obtains the private object through the service role and verifies its downloaded bytes against the recorded SHA-256 digest before streaming it. Explicit consent and sign/decline actions use the restricted database RPC.

The invitation URL is currently shown once for manual delivery. Automatic email delivery and a fully configured end-to-end preview environment remain follow-up work. The server-only document route requires `SUPABASE_SERVICE_ROLE_KEY`; this secret must never be exposed to the browser.

## Signature graphics workspace

The workspace currently offers two browser-local ways to create a reusable signature graphic:

1. **Draw a signature:** pointer input for touch, mouse and stylus, ink color/width controls, undo, clear and transparent PNG export.
2. **Import and clean a photo:** PNG/JPEG/WebP import, paper-tone estimation from border pixels, adjustable cleanup threshold, ink recoloring and transparent PNG export.

Image processing is performed in the browser. The import path limits files to 12 MiB and images to 20 megapixels / 6,000 pixels per dimension. The original image and processed pixels are not uploaded or persisted by these tools. Paper removal is an approximation; users must inspect the exported result and retain their original photo.

**Private organization library:** managers can upload reusable signature or stamp PNG assets into a tenant-scoped private Storage bucket. The first release accepts PNG files up to 8 MiB and 4,000 × 4,000 pixels, records a SHA-256 digest and dimensions, issues short-lived preview URLs, and supports non-destructive archival. Metadata and Storage reads are both organization-scoped; client-side object updates/deletes are not allowed. The initial library is for asset custody and reuse; it does not yet insert these images into a signed PDF.

**PDF placement geometry foundation:** placements are stored in normalized page coordinates, bound to a page and signer, and validated to remain inside the displayed page. The geometry layer accounts for 0°, 90°, 180° and 270° page rotations and converts placements to PDF bottom-left point coordinates. Placement serialization is versioned and deterministic so a later PDF renderer can consume an auditable field layout. This foundation does not yet render PDFs or embed signature graphics. A separate finalization-readiness gate now blocks generation when there are no signers, duplicate or unknown signer references, a signer without a required signature field, an unsigned/declined signer, or invalid placement geometry. This is a workflow completeness check only; it does not verify cryptographic signatures or replace server-side authorization.

## Evidence, assurance and legal status

The signature request foundation records immutable document-version references, signer actions and append-only events. The request workflow must continue to preserve the relationship between signer, intent and the exact bytes presented for signature.

A drawn or imported mark is not, by itself, identity proof. A typed-name or drawn-mark action is not represented as a qualified electronic signature. The downloadable JSON evidence dossier is available to organization owners and administrators. Before export, the server re-downloads the immutable source version from private Storage and recomputes its SHA-256 digest; export stops if the bytes, version digest, signer references, event chronology or required invitation/sign/decline evidence are inconsistent. Signers and events are serialized in a stable order, and each export includes an integrity digest over its JSON payload plus the request lifecycle status and timestamps. The export timestamp means separate exports can have different dossier digests even when the underlying request has not changed. It is a tamper-evident workflow record, not an independently trusted timestamp or identity certificate: anyone able to replace the JSON can recompute its hash, so external signing/anchoring is still required for stronger tamper evidence. The current evidence record does not independently certify identity or provide a qualified external timestamp. Qualified services and jurisdiction-specific legal analysis require an appropriate trust-service provider and separate validation.

## Remaining product slices

- Complete automated security validation for invitation expiry, replay, cross-tenant isolation and document-byte mismatch.
- Configure the server-only Supabase environment and run the real private-document invitation flow end to end.
- Add email delivery and delivery/bounce handling.
- Extend the private asset library with controlled reuse in PDF field placement, retention and reconciliation for failed uploads.
- Add robust PDF field placement and final signed-PDF generation.\n- Add an external trust anchor or server-held signing key for verifiable tamper evidence, plus a downloadable PDF evidence report.
- Add public verification and an appropriate stronger identity-assurance path where required.
\n\n## Evidence dossier foundation\n\nThe current evidence-dossier builder produces a deterministic, versioned JSON record bound to the source document SHA-256 digest. It validates signer/event references, canonical timestamps, unique identifiers, invitation records and consistency between signer status and signed/declined events. This is a structured workflow record, not a cryptographic attestation of identity, consent, document integrity after export, or a qualified electronic signature. Persistence, server-side authorization, tamper-evident signing and PDF embedding remain separate implementation requirements.\n