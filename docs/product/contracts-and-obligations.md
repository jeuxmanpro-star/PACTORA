# Contracts and obligations

## Purpose

The contracts domain records operational agreements and makes their commitments trackable. It is deliberately separate from electronic signature and legal document execution: a contract record in PACTORA is not proof that every party signed, and an internal status change is not a legal acceptance.

## Contract register

Each contract belongs to one organization and receives a transactionally allocated number in the form `CTR-YYYY-00001`. It records a title, counterparty name, type, status, currency, optional value, dates, internal owner and notes. Contract numbers are allocated per organization and year with an atomic counter.

The initial supported contract types are services, sales, purchases, employment, partnerships, leases and other agreements. Lifecycle states are draft, active, completed, terminated and archived. Draft contracts can be archived or submitted for internal approval. Only a different organization owner or administrator may approve a request, which activates the contract; rejection leaves it in draft. Active contracts can be completed, terminated or archived. A contract cannot be marked completed while any obligation remains open or in progress; each must first be fulfilled, waived or cancelled. Terminal states cannot be reopened by the status RPC.

## Obligations

A contract may be created atomically with up to 50 obligations. Each obligation has a title, description, type, due date, optional amount in the contract currency and responsible user. Types include deliverables, payments, milestones, compliance, renewals and other commitments.

Obligation states are open, in progress, fulfilled, waived and cancelled. A fulfilled obligation records the actor and timestamp. Fulfilled, waived and cancelled obligations are terminal in the initial workflow; reopening requires a separate corrective workflow rather than rewriting the history.

## Evidence and event history

Managers can attach evidence metadata to a contract or one of its obligations:
- an explanatory note;
- an external HTTPS/HTTP reference;
- a reference to an existing PACTORA document.

Evidence metadata is not a file upload and does not make an external URL trustworthy. Actual files remain in the private document vault and must be referenced through an authorized document workflow. Contract events and the general audit log preserve creation, lifecycle, obligation and evidence actions.

## Authorization and integrity

- Contract, obligation, evidence and event reads are manager-only in this first release.
- Direct authenticated table writes are revoked; changes use SECURITY DEFINER RPCs with pinned search paths and explicit manager checks.
- Contracts and obligations are tenant-bound; composite foreign keys prevent attaching evidence or obligations across organizations or contracts.
- Contract numbering is allocated atomically per organization/year.
- Contract creation and initial obligations are one transaction.
- Event history is append-only; evidence is inserted through a manager-only RPC.
- Monetary values use integer minor units and one explicit ISO currency; no cross-currency arithmetic is performed.

## Initial workspace interface

The manager-only workspace currently provides a contract register, contract creation with one optional initial obligation, a four-eyes approval request and decision surface, lifecycle transitions, obligation status updates, evidence metadata entry, and overdue/open-obligation indicators. The database RPC supports atomic creation of up to 50 obligations even though the first form intentionally keeps the entry flow smaller. The creator is assigned as the initial internal owner and obligation responsible user. Contract and obligation edits, richer assignment controls and full detail pages remain future work.

## Internal approval workflow

Draft contracts may be submitted by an active organization manager. A separate owner or administrator must approve or reject the request; the requester cannot decide their own submission. Approval activates the contract, rejection leaves it in draft, and the requester or an administrator may cancel a pending request. Only one request may be pending per contract at a time, but a rejected or cancelled draft can be resubmitted. Decisions, requests and cancellations are appended to contract events and the organization audit log. This is an internal four-eyes control, not a counterparty signature or legal execution.

## Deliberate exclusions / next work

This foundation does not claim qualified electronic signatures, enforceability, legal advice, automatic penalties, payment collection, contract templates, renewal notifications, document OCR, or external counterparty access. Next slices should add validated private-document linking, reminders/escalations, counterparty collaboration and provider-backed e-signature with jurisdiction-specific legal review.
