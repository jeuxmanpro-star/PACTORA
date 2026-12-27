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
