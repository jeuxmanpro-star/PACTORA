# PACTORA Signature API v1

The first REST API is intended for trusted server-to-server integrations. It uses a **Supabase user access token** in the Bearer header; the token must belong to an active organization owner, admin or manager. The Supabase anon key alone is not authentication. Dedicated long-lived Pactora API keys and browser CORS access are not part of this first version.

Base path: \`/api/v1\`

## Create a signature request

\`POST /signature-requests\`

Required headers:
- \`Authorization: Bearer <supabase_access_token>\`
- \`Content-Type: application/json\`
- \`Idempotency-Key: <8–128 characters>\`

Example:

\`\`\`http
POST /api/v1/signature-requests
Authorization: Bearer eyJ...
Idempotency-Key: invoice-2026-00042-signature-v1
Content-Type: application/json
\`\`\`

\`\`\`json
{
  "organizationId": "00000000-0000-4000-8000-000000000001",
  "documentId": "00000000-0000-4000-8000-000000000002",
  "documentVersionId": "00000000-0000-4000-8000-000000000003",
  "title": "Signature du contrat fournisseur",
  "expiresInDays": 7,
  "signer": {
    "kind": "external",
    "name": "Aminata Traoré",
    "email": "aminata@example.com"
  }
}
\`\`\`

For an internal member, use:

\`\`\`json
{
  "organizationId": "00000000-0000-4000-8000-000000000001",
  "documentId": "00000000-0000-4000-8000-000000000002",
  "documentVersionId": "00000000-0000-4000-8000-000000000003",
  "title": "Validation interne du contrat",
  "expiresInDays": 3,
  "signer": {
    "kind": "internal",
    "userId": "00000000-0000-4000-8000-000000000004"
  }
}
\`\`\`

A new request returns HTTP 201 with its ID, expiry, status and signing URL. The external URL is a one-time bearer secret; deliver it through a secure channel and store it immediately. The API never stores the raw token.

Idempotent replay returns HTTP 200 and the original request ID. For security, an external one-time signing URL is not returned again on replay; the integration must retain the original response. Reusing the same key with a different normalized request body returns HTTP 409.

## Retrieve request status

\`GET /signature-requests/{requestId}\`

Requires the same Bearer token and an active manager role in the request's organization. Returns the request status, exact document digest, expiry, completion timestamp and signer progress. It does not return signature payloads or private document content.

## Error format

\`\`\`json
{
  "error": {
    "code": "idempotency_conflict",
    "message": "This Idempotency-Key was already used with a different request body."
  }
}
\`\`\`

Common statuses: 400 invalid input, 401 invalid/missing token, 403 insufficient role, 404 unavailable resource, 409 idempotency or source-integrity conflict, 503 missing public-origin configuration.

## Security and current limits

- API calls are user-scoped and organization-scoped through Supabase RLS.
- External token hashes and idempotency-key hashes are stored; raw secrets are not.
- The API binds the request to the downloaded source file's SHA-256 digest.
- The caller is responsible for delivering external signing URLs.
- Email/SMS delivery, dedicated Pactora API keys, webhook subscriptions, rate-limit plans and automatic signed-PDF assembly are subsequent API phases.
