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

## Public organization form write path — 28 December 2026

- The public form page submits through `POST /api/public/forms/[slug]`, which validates the published form schema and answers, computes a server-side request fingerprint, and calls the database rate limiter before inserting a response.
- The underlying RPCs `consume_public_form_submission_limit(text,text,integer,integer)` and `submit_public_organization_form(text,jsonb)` were also directly executable by `anon` and `authenticated`. A caller could bypass the HTTP route and its rate-limit sequence by invoking the insert RPC directly; the rate-limit RPC also accepted a caller-chosen fingerprint and could be spammed to create rate-limit rows.
- Remediation in the repository: revoke both RPCs from `PUBLIC`, `anon`, and `authenticated`; grant execution only to `service_role`; call them from the server route using the server-only Supabase admin client after validating the public form and answers.
- The public read RPC `get_public_organization_form` remains available to anonymous visitors because the published form itself is intentionally public. Public aggregate results remain governed by the form's `publicResults` setting.
- The migration and database integration assertions are versioned in the repository. The migration has now been applied and verified on the connected **development** project `pactora-dev`; PostgreSQL confirms `anon=false`, `authenticated=false`, and `service_role=true`. This is not a production database: no separate production Supabase project has been provisioned.

## Developer API rate-limit enforcement — 28 December 2026

- The public RPC `consume_organization_api_rate_limit(text,integer,integer)` previously accepted the quota and window length as caller-supplied arguments. The Next.js API itself still enforced its fixed 120-requests-per-60-seconds check, so direct RPC calls did not bypass that HTTP guard; however, a key holder could create independent caller-chosen quota windows and generate unnecessary writes to the internal rate-limit table, outside the intended API boundary.
- Remediation: the Next.js authentication boundary now calls this mutation through the server-only Supabase admin client. The migration revokes `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`, and grants it only to `service_role`. The API key itself remains validated by the existing hash-based RPC; resource RPCs continue using the request-scoped client.
- Database integration tests assert that client roles cannot execute the quota RPC and that `service_role` can. The migration has now been applied to `pactora-dev` and verified directly in PostgreSQL: `anon` and `authenticated` cannot execute the quota RPC, while `service_role` can. The Supabase advisor count for anonymous SECURITY DEFINER functions dropped from 32 to 31. Production remains a separate, unprovisioned environment.

## Public signature link expiry — 28 December 2026

- The public signing-request resolver remains callable by anonymous visitors because it is protected by a high-entropy bearer token; removing anonymous execution would break legitimate signer access.
- The resolver now returns no row once the envelope expires or leaves the `sent` / `in_progress` states. This prevents an expired link from disclosing signer name, email, document title, or envelope metadata even if the browser continues calling the resolver.
- Invalid token lengths are rejected before hashing; the resolver uses SHA-256 over the provided bearer token and a fixed `search_path`.
- Migration `20261228140000_hide_expired_public_signature_metadata.sql` is committed on `main` and has been applied to `pactora-dev`. Direct PostgreSQL verification confirmed the anonymous grant remains available and an expired/nonexistent token resolves to zero rows. The repository integration script also includes an expired-link privacy assertion. Production remains unverified until a separate production Supabase project exists.
