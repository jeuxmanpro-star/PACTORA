# Pactora Trust Review Console and Institutional Evidence Vault

## Platform review console
The internal console is available only to authenticated users explicitly provisioned in `platform_verification_reviewers`. This table has no authenticated-user write/read grants or self-enrollment endpoint. A trusted operator provisions reviewer identities out of band using the service role.

Reviewers can inspect the organization dossier and current evidence version, open a short-lived private download URL, start a review, accept, reject, request a replacement/additional information, record a reason code and message, and set an expiry date on acceptance.

The database enforces reviewer identity, current-version matching, allowed state transitions, mandatory explanations for rejection/replacement, and append-only decision/audit history. Organization owners/admins cannot invoke the review RPC.

## Institutional Evidence Vault
Accepting a version creates an immutable snapshot binding the organization profile identifiers, document category/title, exact version ID, filename/MIME/size, file SHA-256, reviewer identity, decision and review time. The canonical JSON representation is hashed with SHA-256 and stored with the snapshot.

The vault is a custody/traceability record. It does not independently establish issuing-authority authenticity, legal validity or qualified certification. A provider attestation digest is referenced only when available; the original provider proof is not copied.

## Security and limits
- No public reviewer signup; reviewer provisioning remains out-of-band.
- Reviewer access is checked server-side against the provisioned reviewer table.
- Private Storage; reviewer download URLs expire after 60 seconds.
- Organization admins can read their own sealed snapshots through RLS, but cannot write or mutate them.
- This feature does not perform government registry lookups, OCR, biometrics, accredited KYC/KYB or automated legal analysis.
