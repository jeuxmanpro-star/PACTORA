# Pactora Institutional Evidence Center

## Purpose
The Evidence Center extends the self-declared institutional profile with a private, versioned dossier of supporting evidence. It is a collection and custody workflow, not a legal-registry lookup or an identity certification.

## Supported evidence categories
- Registration / commercial registry certificate
- Tax registration
- Proof of registered address
- Legal representative identity
- Beneficial ownership declaration
- Board mandate or appointment decision
- Operating licence / authorization
- Other justified supporting evidence

Organizations should collect only documents necessary for the selected legal entity and review purpose. This first release intentionally avoids claiming that every category is mandatory in every country.

## Upload and version lifecycle
1. An active organization owner/admin uploads a PDF, JPEG, PNG or WebP file (maximum 15 MiB).
2. The server checks the declared MIME type against file-signature bytes and computes SHA-256.
3. The object is uploaded to a private tenant-scoped bucket. It is not readable until a matching version row is registered.
4. Every replacement creates a new version. Existing version metadata and event history are immutable.
5. The current version is eligible for a platform review. A replacement after review is a new version and returns to a replacement-needed state.

## Review authority
Tenant owners and admins may submit and download their organization's evidence. They cannot update review status, approve their own documents, or mutate an existing version. The review RPC is reserved to the platform service role and records an append-only decision event and audit record. The platform reviewer workflow/UI and provider-backed registry checks are separate future integrations.

## Security and privacy
- Private Storage bucket; no public object URLs.
- Tenant-scoped object paths and RLS.
- Downloads use short-lived signed URLs after active membership/role checks.
- Only owner/admin roles can access this institutional evidence surface.
- SHA-256 is an integrity fingerprint for the bytes uploaded; it does not prove authenticity, issuer authority, or legal validity.
- No automatic deletion/retention period is imposed here. A retention schedule, legal hold, deletion and privacy-review process must be designed for each supported market before production rollout.

## Explicit limitations
This block does not validate documents against government registries, does not perform OCR or biometric identity matching, does not provide KYC/KYB accreditation, and does not connect a real external reviewer. An uploaded or hashed document is not an accepted or verified document. Statuses such as accepted/rejected are platform-review outcomes only.
