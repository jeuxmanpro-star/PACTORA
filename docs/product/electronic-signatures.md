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

**Private organization library:** managers can upload reusable signature or stamp PNG assets into a tenant-scoped private Storage bucket. The first release accepts PNG files up to 8 MiB and 4,000 × 4,000 pixels, records a SHA-256 digest and dimensions, issues short-lived preview URLs, and supports non-destructive archival. Metadata and Storage reads are both organization-scoped; client-side object updates/deletes are not allowed. The private assets are now consumed by the visual PDF placement editor and the server-side finalization engine; archival remains non-destructive for assets already referenced by a signing request.

**PDF placement geometry foundation:** placements are stored in normalized page coordinates, bound to a page and signer, and validated to remain inside the displayed page. The geometry layer accounts for 0°, 90°, 180° and 270° page rotations and converts placements to PDF bottom-left point coordinates. Placement serialization is versioned and deterministic so a later PDF renderer can consume an auditable field layout. The server-side PDF renderer now opens the original PDF, verifies its SHA-256 against the approved version, checks that supplied page dimensions and rotations match the actual PDF, validates the finalization-readiness gate and consent/signature evidence, verifies every referenced PNG against its registered digest, and embeds the graphics into their assigned pages. The renderer preserves the original pages, fits graphics inside their target rectangles, respects page rotation, and attaches a machine-readable JSON evidence dossier containing source and asset digests, signer consent/signature timestamps, placements and caller-supplied audit events. It returns a separate SHA-256 digest for the generated PDF. Placement persistence is now tenant-scoped in `signature_placements`. Managers replace the complete placement set through one atomic RPC; direct client writes are denied, every signer must receive a required signature field, and placement changes are frozen as soon as an invitation is opened or the request leaves its initial pending state. Every referenced asset must be a ready private-library PNG of the matching signature/stamp type. The manager workspace now exposes finalization for completed requests. Its server action rechecks the active manager role, loads the exact immutable source version, frozen placements, signer consent/signature evidence, private PNG bytes and append-only events, then calls the renderer. It reserves a tenant-scoped finalization attempt, uploads the PDF to the private `pactora-finalized-signatures` bucket, and records the output SHA-256, embedded-evidence SHA-256, size, page count and placement count. Only one ready final PDF is allowed per request; failed uploads are audited and may be retried as a new attempt. The download route is manager-only, streams from private Storage and recalculates the output digest and byte size before returning the file. This does not create a qualified cryptographic signature, independently certify identity, or provide an externally anchored timestamp.

**Visual PDF placement editor:** managers can open the exact PDF version through an authenticated, checksum-verifying preview route. PDF.js renders the pages in the browser; managers choose a signer and private signature/stamp asset, click a page to place a field, drag to move it and resize it with a handle. The editor supports page navigation, normalized geometry, per-field rotation and required-signature flags. Saving sends the complete placement set through one manager-only atomic RPC. Every signer must have a required signature field. The invitation must not be shared until placements are configured; once any signer opens the invitation, the database freezes the placement set. PDF.js worker assets are copied into the public build output during dependency installation.

**Public verification:** after a final PDF is ready, an organization manager can explicitly create a public verification link or revoke/renew it. The URL contains a 256-bit random bearer token; only its SHA-256 digest is stored. Creating a replacement revokes the previous active link. The public page reveals only the document title, final/source/evidence digests, file size, page count, placement count and finalization time; it never exposes signer names, e-mail addresses, private Storage paths or the PDF itself. On each visit, the server downloads the private final PDF and recalculates its SHA-256 and byte size before reporting integrity as confirmed. Invalid, unknown or revoked tokens return not found. The page is excluded from search indexing. Public verification confirms only that the bytes currently held by Pactora match the recorded finalization digest; it does not establish identity, legal capacity, intent, or qualified-signature status.

## Evidence, assurance and legal status

The signature request foundation records immutable document-version references, signer actions and append-only events. The request workflow must continue to preserve the relationship between signer, intent and the exact bytes presented for signature.

A drawn or imported mark is not, by itself, identity proof. A typed-name or drawn-mark action is not represented as a qualified electronic signature. The current evidence record does not independently certify identity or provide a qualified external timestamp. Qualified services and jurisdiction-specific legal analysis require an appropriate trust-service provider and separate validation.

## Remaining product slices

- Complete automated security validation for invitation expiry, replay, cross-tenant isolation and document-byte mismatch.
- Configure the server-only Supabase environment and run the real private-document invitation flow end to end.
- Add email delivery and delivery/bounce handling.
- Add automated browser tests for PDF.js rendering, touch dragging, resizing, rotated pages and invitation-lock behavior.
- Add automatic invitation email delivery and delivery/bounce handling.
- Harden asset upload reconciliation and retention cleanup for abandoned objects.
- Add public verification and an appropriate stronger identity-assurance path where required.
