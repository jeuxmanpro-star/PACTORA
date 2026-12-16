# Organization audit activity center

## Purpose

The organization activity center exposes a readable, paginated view of the existing append-only `audit_logs` stream. It is a governance surface for owners and administrators, not a general activity feed.

## Authorization boundary

- The page requires an authenticated user with an active `owner` or `admin` membership in the requested organization.
- Unauthorized users receive a not-found response rather than confirmation that an audit stream exists.
- The page checks membership before querying audit events.
- The database's `audit_logs_select_org_admins` RLS policy independently enforces the same owner/admin boundary.
- Client roles have SELECT only; no client INSERT, UPDATE or DELETE policy is provided for audit logs.

## Data minimization

The UI selects only `id`, `action`, `entity_type` and `created_at`. It deliberately does not select or render `metadata`, `actor_user_id`, request identifiers or entity UUIDs. Audit metadata can contain contact names, payment amounts and other commercially sensitive values; those values must not be copied into a broad timeline without a separate disclosure review.

Event labels are resolved through `src/lib/audit.ts`. Unknown future action keys receive a neutral generic label instead of exposing raw database payloads.

## Current event coverage

- Organization creation.
- Private document version upload, update and archive.
- Contact creation, update, archive and restore.
- Sales document creation and status changes.
- Payment recording.
- Expense creation, approval/status changes and outgoing payment recording.
- Expense budget creation/updates and activation.

The event stream is paginated in descending timestamp order, with a stable UUID tie-breaker and 50 events per page. The headline count is the exact database count visible to the administrator; category totals describe only the current page.

## Explicit limitations

- This is not a tamper-proof external archive or a compliance certification.
- Actor names are not displayed; the current profile RLS model does not authorize broad profile lookup from this page.
- Membership/role changes, authentication events, export/download events, retention enforcement and privileged maintenance actions still need explicit coverage.
- Existing event triggers and the page must be integration-tested against a migrated disposable Supabase project, including owner/admin/member/cross-tenant identities.
- Audit retention, export format, legal hold and deletion policy remain product/security decisions.


## Contract governance events

The activity center presents contract creation and lifecycle changes, obligation updates, evidence additions, and internal approval requests, approvals, rejections and cancellations. Approval events describe the internal four-eyes workflow only; they do not imply that a counterparty signed or legally executed an agreement.

## Treasury audit events

The activity center presents `cash_account.created`, `cash_account.archived`, `cash_transfer.recorded` and `cash_movement.attributed` as safe, metadata-free summaries. In particular, historical attribution is described as a link to an existing financial entry; the original payment/refund/expense-payment ledger is never edited or duplicated.


## Document integrity events

The activity center summarizes on-demand SHA-256 checks of private document versions. The event records only the version identifier, algorithm and match outcome; file bytes and digest values are not copied into audit metadata.
