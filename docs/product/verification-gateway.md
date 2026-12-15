# Pactora Verification Gateway

## Current callback adapter
The first adapter is a provider-neutral HMAC contract named `generic_hmac_v1`. It is a technical integration boundary, not a connection to a real KYC/KYB provider.

Endpoint: `POST /api/webhooks/institutional-verification`

Required headers:
- `x-pactora-provider: generic-hmac-v1`
- `x-pactora-timestamp: <unix-seconds>`
- `x-pactora-signature: v1=<lowercase-hex-hmac-sha256>`

Signature input is the exact UTF-8 string `<timestamp>.<raw-request-body>`, signed with the server-only `PACTORA_VERIFICATION_PROVIDER_SECRET`. The timestamp tolerance is five minutes. Payload size is limited to 32 KB. The secret must contain at least 32 UTF-8 bytes.

## Normalized event contract
Strict JSON fields:
- `eventId`: stable provider event identifier (idempotency key)
- `organizationId`: target Pactora organization UUID
- `profileSubmittedAt`: exact submitted profile version timestamp
- `providerSubject`: provider's stable subject reference
- `decision`: `verified`, `rejected`, or `needs_information`
- `assuranceLevel`: `basic`, `substantial`, `high`, or `unknown`
- `reasonCode`: optional non-sensitive machine code
- `checkedAt`: provider decision timestamp
- `evidenceSha256`: digest of the provider's retained evidence/attestation

The gateway hashes the exact raw payload. It never stores the raw payload or identity documents in the event ledger.

## Security properties
- HMAC-SHA256 with constant-time comparison.
- Replay window and strict payload schema.
- Database idempotency on provider key + event ID.
- Reuse of an event ID with a different payload digest is rejected.
- Callback must target the exact currently submitted profile version.
- Database applies the decision, event ledger and organization audit event in one transaction.
- Service-role-only RPC; no authenticated browser caller can submit a decision.
- Append-only provider event ledger.
- Provider decisions are not accepted for draft, already reviewed or mismatched profile versions.

## Configuration and limitations
Set `PACTORA_VERIFICATION_PROVIDER_SECRET` only in the server runtime secret store. Do not put it in a `NEXT_PUBLIC_*` variable, source code, or repository file. No provider credentials or secret are included in this PR. No actual KYC/KYB provider is connected by this code alone. The provider must sign the exact body and supply the documented normalized contract, or a dedicated provider-specific adapter must map its verified webhook into this contract.

This adapter does not validate the provider's legal authority, accreditation, source registry, or underlying evidence. A production integration still requires provider due diligence, secure document/evidence retention, privacy review, and a human-review path for ambiguous outcomes.
