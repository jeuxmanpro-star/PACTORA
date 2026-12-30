# ADR 0002 — Tenant isolation is a server-side invariant

- Status: Accepted
- Date: 2026-12-13

## Decision

Every organization-owned record must carry an organization/tenant identifier. Authorization must derive the active user and their membership from a trusted server-side identity session. A tenant identifier supplied by the browser is a selector, never proof of access.

Database policies must deny access by default and validate membership and role for every tenant-scoped operation. Service-role credentials, if introduced, must remain server-only and must not be used as a shortcut around authorization.

## Required controls

1. Enforce tenant predicates in database policies, not only in UI code.
2. Test cross-tenant read, insert, update and delete attempts.
3. Scope object-storage paths to tenant and resource identifiers; verify access before issuing short-lived signed URLs.
4. Record sensitive administrative and data-access events in an append-only audit trail.
5. Never expose private documents through public buckets or predictable public URLs.
