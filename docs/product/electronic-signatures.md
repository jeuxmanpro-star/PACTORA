# Pactora Sign — electronic signatures

Pactora Sign separates an electronic-signature ceremony from reusable signature graphics. A drawn or imported image is an editable visual asset; it is not proof that a particular person consented to sign a particular document.

## Request and invitation workflow

A manager creates a signature request against one active document and one exact registered version. The version must have a SHA-256 checksum. A request supports up to ten ordered external signers:
- Each signer has a distinct email address, display name and individual bearer invitation token.
- Signing order is explicit and sequential. A signer cannot preview, mark the invitation as viewed or complete the signature while any earlier signer remains unsigned. The database also rejects a direct signing RPC call until that signer has opened the eligible invitation.
- The database stores only the SHA-256 digest of each invitation token, never the bearer token.
- The invitation resolver exposes the document title, signer metadata and version digest, but not private Storage coordinates.
- A server-only route obtains the private object through the service role and verifies its downloaded bytes against the recorded SHA-256 digest before streaming it. Only after that verification does the server record the invitation as viewed; a direct signing RPC cannot skip this step.
- Explicit consent and sign/decline actions use the restricted database RPC. A declined signer closes the request; all signers must sign for the request to complete.

Invitation delivery uses a server-side Resend adapter and an encrypted queue:
- The bearer URL is encrypted with AES-256-GCM before it is persisted in the queue. The invitation table continues to store only the SHA-256 token digest.
- New invitations enter an `awaiting_configuration` state. They are not eligible for worker claims until the manager saves the required signature fields for every signer; that save atomically activates the staged email jobs. The database independently enforces the same placement-readiness gate for public document access and signing.
- A scheduled worker claims due jobs atomically with `FOR UPDATE SKIP LOCKED`, processes bounded batches and records provider message IDs without exposing them to public invitees.
- Transient provider errors use bounded exponential backoff (up to five attempts); permanently failed messages can be retried by an authorized organization manager while the invitation remains valid.
- The manager workspace shows queued, sending, accepted-by-provider, delivered, delayed, bounced, complained, retrying and failed states. “Sent” means accepted by the provider, not read or delivered to the recipient.
- The sender checks request state, signer state and expiry before claiming work. Expired, revoked or already-actioned invitations are cancelled instead of being sent.
- Up to two reminder emails are queued at 48-hour intervals only for the active signer, while the request and invitation remain valid. A signer who has already signed, declined or is waiting for an earlier signer is not reminded.
- The scheduled lifecycle marks overdue requests and their still-pending signers as expired. A manager can resend a previously accepted/delayed invitation or retry a permanently failed delivery, but only while the request and signer invitation remain actionable.
- Configure `RESEND_API_KEY`, `PACTORA_EMAIL_FROM`, `PACTORA_EMAIL_ENCRYPTION_KEY`, `RESEND_WEBHOOK_SECRET`, `CRON_SECRET` and `SUPABASE_SERVICE_ROLE_KEY` as server-only secrets. Until all delivery secrets are present, request creation safely falls back to one-time manual links rather than silently queueing mail. The encryption key is 32 random bytes encoded as 64 hexadecimal characters. Never commit real values or expose them through `NEXT_PUBLIC_*`.

A signed Resend webhook verifies the Svix signature and timestamp, deduplicates provider event IDs and records delivered, delayed, bounced and complained states in the signer dossier. Bounce and complaint events are terminal delivery states; they do not silently trigger another send. Provider-domain verification and an operator-facing webhook health view remain follow-up work. Invitation validity is capped at seven days by the current external invitation lifecycle. The server-only document route requires `SUPABASE_SERVICE_ROLE_KEY`; this secret must never be exposed to the browser.

## Signature graphics workspace

The workspace currently offers two browser-local ways to create a reusable signature graphic:

1. **Draw a signature:** pointer input for touch, mouse and stylus, ink color/width controls, undo, clear and transparent PNG export.
2. **Import and clean a photo:** PNG/JPEG/WebP import, paper-tone estimation from border pixels, adjustable cleanup threshold, ink recoloring and transparent PNG export.

Image processing is performed in the browser. The import path limits files to 12 MiB and images to 20 megapixels / 6,000 pixels per dimension. The original image and processed pixels are not uploaded or persisted by these tools. Paper removal is an approximation; users must inspect the exported result and retain their original photo.

**Private organization library:** managers can upload reusable signature or stamp PNG assets into a tenant-scoped private Storage bucket. The first release accepts PNG files up to 8 MiB and 4,000 × 4,000 pixels, records a SHA-256 digest and dimensions, issues short-lived preview URLs, and supports non-destructive archival. Metadata and Storage reads are both organization-scoped; client-side object updates/deletes are not allowed. The private assets are consumed by the visual PDF placement editor and the server-side finalization engine; archival remains non-destructive for assets already referenced by a signing request.

**PDF placement geometry foundation:** placements are stored in normalized page coordinates, bound to a page and signer, and validated to remain inside the displayed page. The geometry layer accounts for 0°, 90°, 180° and 270° page rotations and converts placements to PDF bottom-left point coordinates. Placement serialization is versioned and deterministic.

**Visual PDF placement editor:** managers can open the exact PDF version through an authenticated, checksum-verifying preview route. PDF.js renders the pages in the browser; managers choose a signer and private signature/stamp asset, click a page to place a field, drag it to move and resize it with a handle. The editor supports page navigation, normalized geometry, per-field rotation and required-signature flags. Saving sends the complete placement set through one manager-only atomic RPC. Every signer must have a required signature field backed by a ready private asset. The database refuses to reveal the PDF, mark an invitation as viewed or accept a signature until all signers have a required signature field; the public page explains when the manager is still preparing placements. Once any signer opens an eligible invitation, the database freezes the placement set. PDF.js worker assets are copied into the public build output during dependency installation.

**PDF finalization:** the server-side renderer opens the original PDF, verifies its SHA-256 against the approved version, checks that supplied page dimensions and rotations match the actual PDF, validates the finalization-readiness gate and consent/signature evidence, verifies every referenced PNG against its registered digest, and embeds the graphics into their assigned pages. The renderer preserves the original pages, fits graphics inside their target rectangles, respects page rotation, and attaches a machine-readable JSON evidence dossier containing source and asset digests, signer consent/signature timestamps, placements and caller-supplied audit events. It returns a separate SHA-256 digest for the generated PDF.

The manager workspace exposes finalization for completed requests. Its server action rechecks the active manager role, loads the exact immutable source version, frozen placements, signer consent/signature evidence, private PNG bytes and append-only events, then calls the renderer. It reserves a tenant-scoped finalization attempt, uploads the PDF to the private `pactora-finalized-signatures` bucket, and records the output SHA-256, embedded-evidence SHA-256, size, page count and placement count. Only one ready final PDF is allowed per request; failed uploads are audited and may be retried as a new attempt. The download route is manager-only, streams from private Storage and recalculates the output digest and byte size before returning the file.

This does not create a qualified cryptographic signature, independently certify identity, or provide an externally anchored timestamp.

## Evidence, assurance and legal status

The signature request foundation records immutable document-version references, signer actions and append-only events. The request workflow preserves the relationship between each signer, their intent, their signing order and the exact bytes presented for signature.

A drawn or imported mark is not, by itself, identity proof. A typed-name action is not represented as a qualified electronic signature. The current evidence record does not independently certify identity or provide a qualified external timestamp. Qualified services and jurisdiction-specific legal analysis require an appropriate trust-service provider and separate validation.

**Public verification:** a manager can issue, revoke or renew a public verification link for a ready final PDF. The URL contains a 256-bit random bearer token; only its SHA-256 digest is stored. Replacing a link revokes the previous one. The public resolver returns only an opaque reference, technical hashes, file dimensions, signer count and completion/finalization times; it does not reveal the document title, signer names, e-mail addresses or private Storage paths. On every visit, Pactora downloads the private final PDF and recomputes its SHA-256 and byte size. A visitor can also select a separately received PDF; its SHA-256 is calculated locally in the browser and compared without uploading the file. Invalid or revoked tokens return not found. The public page is excluded from search indexing and uses a no-referrer policy. This verifies byte integrity only, not signer identity or qualified-signature status.

**Pactora Evidence Vault:** from a ready finalization, an active organization manager can seal an immutable evidence snapshot. The snapshot includes the document/version reference, source/final/evidence SHA-256 digests, final PDF dimensions, signer order and typed consent/signature evidence, frozen placements, the complete signature-event timeline and matching organization audit-log entries for the request/finalization. The server stores both the structured payload and its exact canonical JSON UTF-8 string; PostgreSQL checks that parsing the string yields the same JSONB payload, computes SHA-256 over those exact UTF-8 bytes, and stores the payload, canonical string, digest, counts and creator in a dedicated table. The JSON export includes the canonical string so an auditor can independently recompute the snapshot digest. Update and delete operations are blocked by a database trigger. The manager-only workspace lists prior snapshots and exports each one as JSON or as a printable PDF technical report. Exports are private, non-cacheable and re-check the active manager role; the JSON contains the full structured dossier while the PDF is a human-readable report. Creating another snapshot never overwrites an earlier one.

The vault is an application evidence container, not an independent trust-service attestation. Its digest proves the integrity of the stored snapshot representation; the PDF/source hashes allow separate byte-integrity comparison. It does not independently prove a signer's civil identity, legal capacity or intent, and it is not a qualified electronic signature or qualified timestamp. Retention policy, external trust-provider anchoring and institutional verification remain separate future integrations.

## Remaining product slices

- Complete automated security validation for invitation expiry, replay, cross-tenant isolation, early access by later signers and document-byte mismatch.
- Configure the server-only Supabase environment and run the real private-document invitation flow end to end.
- Add email delivery and delivery/bounce handling.
- Add automated browser tests for PDF.js rendering, touch dragging, resizing, rotated pages and invitation-lock behavior.
- Harden asset upload reconciliation and retention cleanup for abandoned objects.
- Add an appropriate stronger identity-assurance path where required.\n- Add automated export and vault immutability/security validation, including cross-tenant access and JSONB digest recomputation.
