# Contracts and obligations

## Purpose

The contracts domain records operational agreements and makes their commitments trackable. It is deliberately separate from electronic signature and legal document execution: a contract record in PACTORA is not proof that every party signed, and an internal status change is not a legal acceptance.

## Contract register

Each contract belongs to one organization and receives a transactionally allocated number in the form `CTR-YYYY-00001`. It records a title, counterparty name, type, status, currency, optional value, dates, internal owner and notes. Contract numbers are allocated per organization and year with an atomic counter.

The initial supported contract types are services, sales, purchases, employment, partnerships, leases and other agreements. Lifecycle states are draft, active, completed, terminated and archived. Draft contracts can be archived or submitted for internal approval. Only a different, active organization owner or administrator may approve a request; the requester cannot decide their own submission. A request is refused when no independent active approver exists, preventing an unreviewable pending state. Approval activates the contract; rejection leaves it in draft. Active contracts can be completed, terminated or archived. A contract cannot be marked completed while any obligation remains open or in progress; each must first be fulfilled, waived or cancelled. Terminal states cannot be reopened by the status RPC.

## Obligations

A contract may be created atomically with up to 50 obligations. Each obligation has a title, description, type, due date, optional amount in the contract currency and responsible user. Types include deliverables, payments, milestones, compliance, renewals and other commitments.

Obligation states are open, in progress, fulfilled, waived and cancelled. A fulfilled obligation records the actor and timestamp. Fulfilled, waived and cancelled obligations are terminal in the initial workflow; reopening requires a separate corrective workflow rather than rewriting the history.

## Evidence and event history

Managers can attach evidence metadata to a contract or one of its obligations:
- an explanatory note;
- an external HTTPS/HTTP reference;
- a reference to an existing PACTORA document.

Evidence metadata is not a file upload and does not make an external URL trustworthy. A `document_reference` is now bound to an actual document in the same organization: the document must be active, not archived and have at least one registered version. The database stores its `document_id` under a composite tenant-bound foreign key, and the workspace only offers versioned documents from the private vault. Existing historical free-form references remain readable; they are not silently converted or treated as verified links. Contract events and the general audit log preserve creation, lifecycle, obligation and evidence actions.

## Authorization and integrity

- Contract, obligation, evidence and event reads are manager-only in this first release.
- Direct authenticated table writes are revoked; changes use SECURITY DEFINER RPCs with pinned search paths and explicit manager checks.
- Contracts and obligations are tenant-bound; composite foreign keys prevent attaching evidence or obligations across organizations or contracts.
- Contract numbering is allocated atomically per organization/year.
- Contract creation and initial obligations are one transaction.
- Event history is append-only; evidence is inserted through a manager-only RPC.
- Monetary values use integer minor units and one explicit ISO currency; no cross-currency arithmetic is performed.

## Initial workspace interface

The manager-only workspace provides a contract register, contract creation with one optional initial obligation, a four-eyes approval request and decision surface, lifecycle transitions, obligation status updates, evidence metadata entry, an organization-wide eight-item upcoming/overdue priority queue and a global in-app notification center with an eight-item quick view and a full 100-item personal history page. The priority queue is computed in PostgreSQL across every active contract, independently of the currently visible register page. The database RPC supports atomic creation of up to 50 obligations even though the first form intentionally keeps the entry flow smaller. The creator is assigned as the initial internal owner and obligation responsible user. Richer assignment controls and contract editing remain future work.

## Electronic signature boundary

Internal contract approval is a four-eyes operational control and is not a counterparty signature. Pactora Sign maintains a separate organization-scoped signing request tied to an exact versioned document and its SHA-256 digest. Internal signers must be active organization members; external signers may receive an invitation without a Pactora account. The initial database foundation stores only invitation-token digests and an append-only event journal. Invitation delivery, consent capture, signature assets and final proof dossiers are separate subsequent capabilities. The native baseline is not described as a qualified electronic signature.

## Internal approval workflow

Draft contracts may be submitted by an active organization manager. A separate owner or administrator must approve or reject the request; the requester cannot decide their own submission. Approval activates the contract, rejection leaves it in draft, and the requester or an administrator may cancel a pending request. Only one request may be pending per contract at a time, but a rejected or cancelled draft can be resubmitted. Decisions, requests and cancellations are appended to contract events and the organization audit log. This is an internal four-eyes control, not a counterparty signature or legal execution.

## Reminders, escalation and notification delivery

The daily scheduler runs at 00:17 UTC and evaluates each organization's local calendar date using its configured IANA time zone. It creates in-app notifications for active contracts and open/in-progress obligations at these checkpoints:

- 7 days before the due date (daily execution window: 5–7 days before);
- 3 days before the due date (window: 2–4 days before);
- on the due date;
- 1 day overdue (window: 1–2 days overdue);
- 7 days overdue (window: 7–8 days overdue);
- 30 days overdue (window: 30–31 days overdue).

The responsible member and contract owner receive ordinary reminders. At 7 and 30 days overdue, active organization owners and administrators are added as escalation recipients. A unique recipient/obligation/due-date/checkpoint key makes the scheduler idempotent and prevents repeated notifications when the endpoint is retried. A missed daily run can still be recovered within the relevant checkpoint window.

Notifications are private to their recipient under RLS. Their content and history are immutable; a user may only acknowledge their own notification as read. Contract approval requests notify independent approvers, and approval/rejection decisions notify the requester. The scheduled processor is callable only with a service-role JWT. The application cron endpoint additionally requires `CRON_SECRET` and uses `SUPABASE_SERVICE_ROLE_KEY`; configure both as server-only deployment environment variables. The Vercel schedule is declared in `vercel.json`.

This first delivery is in-app only. It does not send email, SMS or WhatsApp, and it does not claim a reminder was externally delivered. Notification preferences, configurable escalation policies, outbound providers and delivery receipts remain separate work.

## Deliberate exclusions / next work

This foundation does not claim qualified electronic signatures, enforceability, legal advice, automatic penalties, payment collection, contract templates, document OCR, or external counterparty access. Next slices should add configurable renewal policies, counterparty collaboration and provider-backed e-signature with jurisdiction-specific legal review.


## Query limits and reporting scope

The contract register uses exact-count pages of 50 contracts. The register's inline obligation/evidence/approval previews remain bounded working sets (up to 1,000 obligations, 1,000 recent evidence records and 500 recent approval requests); each contract dossier is the authoritative complete view and paginates obligations, evidence, approval requests and immutable events independently in pages of 25. The manager-only `get_contract_register_summary` RPC computes organization-wide totals directly in PostgreSQL using the organization's IANA timezone. The manager-only `get_contract_priority_obligations` RPC independently selects the top eight overdue/due-soon obligations across all active contracts, so changing register pages cannot hide critical commitments. Both RPCs enforce tenant membership. Offset pagination is currently used; keyset/cursor pagination remains a future optimization for extremely deep histories.


## Complete contract dossier and pagination

The organization contract register now uses exact-count pagination in pages of 50 contracts, rather than silently stopping at the first 100. Each contract links to a dedicated dossier. The dossier independently paginates obligations, evidence, approval requests and immutable contract events in pages of 25, with exact counts and tenant-scoped filters. This keeps long-running histories accessible without loading the full organization history into one request. The dossier exposes operational notes, lifecycle controls, approval decisions, private document references and the event journal. The evidence form lists up to 500 obligations for linking and up to 100 recently updated active documents with a registered version; the complete obligation history and document vault remain accessible from their paginated dossier and files workspace.
