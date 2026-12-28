# Initial security threat model

This is a starting checklist, not a security certification.

| Threat | Required mitigation |
| --- | --- |
| Cross-tenant data exposure | Server-derived membership checks, database row-level security, negative tests |
| Public leakage of private files | Private storage by default, short-lived signed access, authorization before URL creation |
| Forged or replayed webhooks | Provider signature verification, idempotency keys, replay windows |
| Unauthorized signature completion | Signer identity/intent checks, expiring tokens, immutable evidence events |
| Privilege escalation | Explicit role matrix, least privilege, server-side authorization |
| Secret leakage | Environment secrets, no secrets in client bundles or Git |
| Audit tampering | Append-only audit model, restricted write path, retention policy |
| AI prompt injection in documents | Treat extracted content as untrusted data; no autonomous privileged actions |

## Baseline requirements

- Enforce HTTPS with HSTS on deployed hosts; never downgrade authenticated sessions to HTTP.
- Validate all external input at trust boundaries.
- Use parameterized database access.
- Apply CSRF protections where cookie-authenticated mutations require them.
- Rate-limit authentication, public links and expensive operations.
- Minimize personal data and define retention/deletion behavior.
- Log security events without logging secrets or document contents.
- Add dependency and secret scanning to CI before production credentials are introduced.

## Public forms and unguessable slugs

- The public form routes `/f/[slug]` and `/f/[slug]/results` resolve tenant-authored form content and aggregated results from an unguessable public slug.
- These pages must not be stored in browser or shared HTTP caches. The application service worker already bypasses `/f/`; the HTTP response policy now also sets `Cache-Control: private, no-store, max-age=0`.
- Use `Referrer-Policy: no-referrer` so the public slug is not sent to third-party origins through the Referer header.
- Public aggregate results remain intentionally public when the form owner enables them; this policy does not change the database RPC authorization or expose individual submissions.
- These headers do not replace database authorization, output validation, rate limiting, or careful exclusion from application-managed Cache API storage.
