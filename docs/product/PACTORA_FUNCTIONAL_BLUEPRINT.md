# PACTORA — Functional Product Blueprint (A → Z)

**Version:** 1.0 — 15 December 2026  
**Status:** Product design baseline; not a declaration that every listed capability is shipped.  
**Parent:** current platform foundation and visual-identity branch.  
**Product promise:** ONE PLATFORM. EVERY OPERATION.

## 0. How to read this blueprint

This document defines the intended end-to-end product, not merely a list of screens. Every domain is described through its users, records, workflows, business rules, failure states, security boundaries and completion criteria.

Status labels are deliberately conservative:

- **Existing foundation:** implementation is visible in the platform foundation or a named open PR.
- **Partial / needs completion:** a meaningful slice exists, but one or more user journeys, integrations, governance rules or operational controls are still absent.
- **Designed target:** product behavior is specified here but must not be represented as already implemented.
- **Release-gated:** requires real staging, security, operational, legal or jurisdictional validation before commercial use.

Open PRs are not production features. A branch can contain working code without that code being integrated into the release branch. The repository's current release branch and PR dependency graph remain the source of truth for integration state.

## 1. Product architecture and operating model

PACTORA is a modular, multi-tenant operations platform for individuals, entrepreneurs, merchants, professionals, SMEs and teams. It connects relationships, documents, commercial operations, cash movements, contracts, signatures, verification and automation through one auditable workspace.

### 1.1 Workspace types

1. **Personal space:** private documents, personal forms, reminders, signatures and records owned by one individual. No organization member can access this space by implication.
2. **Organization space:** shared business records, roles, teams, operational modules, legal/business identity, plans and organization-level audit.
3. **Platform operations space:** restricted internal support, subscription administration, abuse/security operations and platform-level reporting. It is separate from customer organizations and must never inherit tenant access.

An account may belong to multiple organizations and switch context explicitly. Every page, mutation, query, file path, cache entry and generated artifact must be scoped to the active workspace.

### 1.2 Core platform objects

- User identity and profile
- Personal workspace
- Organization and legal/business identity
- Membership, invitation, role and permission
- Contact / customer / prospect / supplier / partner
- Document, immutable document version and file object
- Quote, invoice, credit note, receipt, payment and refund
- Expense, expense payment and budget
- Treasury account, movement attribution and internal transfer
- Contract, obligation, approval, evidence and event
- Signature request, signer, invitation, consent, placement, signed artifact and evidence dossier
- Stamp/seal asset and reusable document template
- Verification record and public verification reference
- Notification, reminder, automation rule, task and webhook delivery
- Subscription, plan, entitlement, usage record and platform invoice
- Audit event

### 1.3 Cross-cutting invariants

- Tenant isolation is enforced by server authorization, database RLS and tenant-bound foreign keys—not by hiding UI controls.
- Client-provided user IDs, organization IDs, roles, file paths, totals, status values or hashes are never trusted as authorization or authoritative facts.
- Issued financial records, signed source versions and append-only event streams are not silently rewritten.
- Money uses exact integer minor units with explicit ISO currency; XOF is not treated as a two-decimal currency.
- All external actions have explicit states: pending, confirmed, failed, expired or reconciled. A timeout is not proof of success.
- Every sensitive mutation has an actor, timestamp, scope, outcome and audit trail.
- Private documents remain private unless a separate, scoped, expiring and revocable share workflow explicitly authorizes access.
- AI output is a proposal until a human approves it. AI must not independently pay, sign, publish, delete, change permissions or disclose private data.
- Light and dark modes, mobile behavior, keyboard access, reduced motion, accessible labels, loading, empty, error and success states are part of each feature—not polish to add later.

## 2. Identity, authentication and workspace governance

**Primary users:** individuals, organization owners, administrators, managers, members and invited collaborators.

### Complete user journey

1. Visitor chooses sign-up or sign-in.
2. Account creation validates email/password and requires email confirmation where configured.
3. Callback safely exchanges the one-time code, establishes the session and routes only to an allow-listed internal destination.
4. User completes profile and chooses personal space or creates/accepts an organization invitation.
5. Organization creation collects name, country, timezone, language, currency and business identity; creator becomes owner atomically.
6. Owner invites members and assigns least-privilege roles.
7. Invited member accepts or rejects; expired/revoked invitations cannot be replayed.
8. User switches organizations; all navigation and data queries re-resolve active membership.
9. Owner/admin manages members, roles, organization settings, security and audit history.
10. User can update profile, change password, recover access, sign out, export their data and request account closure under a controlled retention policy.

### Roles and boundaries

- **Owner:** full organization governance, billing ownership, membership and transfer/closure controls.
- **Admin:** operational governance, members and settings, excluding owner-only destructive or billing-transfer operations unless explicitly delegated.
- **Manager:** operational records and approvals within assigned domain capabilities.
- **Member:** limited day-to-day work.
- **External participant:** access only through a specific invitation, share or signature request.
- **Platform support:** time-limited, audited and explicitly authorized support access; never an invisible superuser path.

### Existing foundation

Supabase SSR authentication, sign-up/sign-in, callback, organization creation, workspace membership and team governance exist in the platform foundation. PR #34 adds a hardened callback and auth redirect behavior plus the glass visual shell. The master brief records these as existing foundations, not launch proof.

### Designed target / remaining work

Password recovery, MFA/passkeys, session/device management, invitation expiry/revocation UI, owner transfer, organization closure, personal workspace lifecycle, data portability, account deletion/retention, platform support tooling, abuse controls and full two-tenant browser journeys need explicit completion and release review.

### Completion criteria

Every role has an explicit permission matrix; cross-tenant access is denied at UI, server, database and Storage layers; recovery and invitation links are single-use and expiring; all membership/role changes are audited; keyboard/mobile flows are complete.

## 3. Organization profile, localization and settings

An organization profile contains legal name, display name, logo, address, country, registration/tax identifiers, business category, contacts, default currency, timezone, locale, date/number formats, fiscal year and document branding.

Settings must distinguish:
- legal identity from visual brand identity;
- default currency from currency on a specific issued document;
- timezone from browser locale;
- organization-wide defaults from per-document overrides;
- configured tax policy from a tax calculation actually applied.

**Existing foundation:** organization settings and team governance are present in the base platform.  
**Designed target:** full profile completeness assistant, localization catalog, multi-language templates, per-country tax profiles, document numbering policy, custom fields, data export, retention and configurable approval policy.

**Completion criteria:** changing defaults never rewrites historical documents; all displayed money/date values retain source currency/timezone; configuration changes are audited.

## 4. CRM — relationship book

**Records:** customers, prospects, suppliers, partners and contacts.

### End-to-end flow

Create contact → classify relationship → add identity and tax data → record communication notes → associate quotes/invoices/contracts/documents → search/filter → update details → archive or restore under policy → inspect relationship history.

Fields include display/legal name, contact type, email, phone, country, tax/registration ID, address, notes, tags, source, owner and lifecycle state.

**Existing foundation:** contact creation, editing and non-destructive archive with audit events exist in the platform foundation.  
**Designed target:** deduplication, merge workflow, import/export, custom fields, segments, contact timeline, consent/preferences, relationship health and external customer portal.

**Rules:** archiving does not delete linked invoices, payments, documents or history; cross-organization contact references are forbidden; sensitive contact data is not copied into general activity feeds.

## 5. Document vault and document creation

**Purpose:** one secure source of truth for files and generated documents.

### End-to-end flow

Create or upload → validate → classify → assign owner and access → create immutable version → preview → collaborate/approve → link to commercial or contract records → share through a scoped channel → download/print/export → archive/retain.

### Document families

- General files and correspondence
- Quotes, invoices, receipts, credit notes and purchase documents
- Contracts, amendments, certificates and reports
- Signature source files and finalized signed PDFs
- Personal identity/administrative documents
- Custom templates and generated forms

### Required behavior

- Private object storage and tenant-bound paths.
- Immutable version history; each version has filename, media type, byte size, creator, timestamp and server-computed SHA-256.
- Upload preflight: filename, extension, MIME, file signature, size and content envelope. Full malware scanning and parser isolation are separate controls.
- Authenticated previews and short-lived downloads; no permanent public storage URL.
- Version comparison, restore-as-new-version, archive, retention and privileged cleanup.
- Templates support organization branding, reusable fields, numbering, locale and currency.
- Print/export preserves pagination, fonts, images and accessible text where possible.

**Existing foundation:** private document vault, immutable version records, signed download routes, commercial numbering, checksum integrity and upload preflight are present across the platform foundation and Sign branches.  
**Partial:** malware scanning, robust content parsing, orphan cleanup/reconciliation, template builder, office-format rendering and complete browser QA remain.

## 6. Commercial operations — quotes, invoices, receipts and credit notes

### Core flow

Contact → quote draft → line items/tax/discount → preview → issue → share → acceptance recorded → convert once into invoice draft → review → issue invoice → record one or more payments → reconcile balance → receipt → overdue follow-up → credit note/refund if needed → immutable history.

### Document rules

- Drafts are editable according to role and workflow.
- Issued documents are immutable in their legally relevant fields; corrections use credit notes, cancellation/void rules or a new revision where allowed.
- Numbering is atomic and unique by organization, document type and fiscal year.
- Line totals, taxes and aggregate totals are calculated server-side with exact decimal arithmetic and configured rounding rules.
- Quote acceptance recorded internally is not a customer signature or proof of legal execution.
- Quote-to-invoice conversion is idempotent and cannot happen twice.
- A receipt is issued only against a recorded payment event.
- Credit notes reduce receivables only when issued; reserved draft credits are shown separately.
- Refunds are distinct cash-out events and cannot exceed actual received cash.
- Invoice status is derived from net receivable and net cash; client-side arbitrary status downgrade is rejected.

### Existing foundation

The commercial core includes contacts, quotes/invoices, numbering, quote conversion, credit notes, refunds, financial reconciliation, immutable issued credit notes and concurrency controls in migrations and tests on the platform branch.

### Designed target / remaining work

Full template editor, tax jurisdiction profiles, recurring invoices, installments, deposits, reminders, customer self-service, payment provider collection, provider webhooks/reconciliation, multi-currency realized exchange differences, export to accounting formats and tax/accounting legal review.

## 7. Expenses, procurement and budgets

### End-to-end flow

Create expense → attach supporting document → classify vendor/category/project → submit for approval if policy requires → approve/reject → schedule payment → record payment from a treasury account → reconcile → report and audit.

Expenses can include supplier bills, operational costs, payroll-like records only where legally appropriate, subscriptions, travel and reimbursements. Procurement should add purchase request → approval → purchase order → goods/service receipt → supplier bill → payment.

**Existing foundation:** expense management, status ledger guards, immutable outgoing payments, budgets and expense payment flows are present in PR #3 and the platform foundation.  
**Designed target:** purchase orders, vendor portal, recurring expense rules, approval matrices, receipt OCR, expense claims, reimbursement workflows, budget alerts and bank statement matching.

**Rules:** an approved expense is not a payment; payment is an immutable event; budget commitments and cash outflows are distinct; a failed provider call must not be recorded as a successful payment.

## 8. Treasury and cash operations

### End-to-end flow

Create cash/bank/Mobile Money account → record opening balance/date → attribute incoming payments/refunds/expense payments → transfer between own accounts → inspect as-of-date balances → reconcile statement → investigate differences → close reconciliation period.

**Existing foundation:** accounts, opening balances, immutable internal transfers, historical movement attribution, account-aware balances and role-gated treasury UI exist.  
**Partial:** bank statement import, reconciliation sessions, matching engine, provider synchronization, statement balance control, controlled adjustments and cash-flow forecasting remain.

**Rules:** no double-counting source ledger entries; future-dated events do not inflate current available cash; transfers are not income or expense; balances are derived from posted attributed movements; currency cannot be mixed.

## 9. Contracts, obligations and approvals

### End-to-end flow

Create contract draft → add parties and terms → define obligations → submit for internal four-eyes approval → independent owner/admin approves or rejects → activate → attach versioned evidence → monitor deadlines → notify responsible people → amend through a versioned process → complete, terminate or archive.

Obligation types include deliverable, payment, milestone, compliance, renewal and custom. Each has owner, due date, amount/currency where relevant, evidence and terminal outcome.

**Existing foundation:** contract register and dossier, internal approval, obligations, evidence links to private documents, append-only event history, reminders and notifications exist in the platform foundation.  
**Partial:** contract editing/versioning, clause/template library, counterparty portal, negotiation/redlines, external execution and richer assignment controls remain.

Internal approval is not counterparty signature. A contract must not be marked complete while open obligations remain unless they are fulfilled, waived or cancelled under an authorized workflow.

## 10. Pactora Sign — complete signature lifecycle

This is a first-class document workflow, not a decorative signature image tool.

### Complete journey

1. Select a registered immutable document version.
2. Create request, choose signers, signer order and deadline.
3. Configure signing fields and required signature/stamp placements.
4. Review the multipage PDF and field positions.
5. Send invitations through configured channels.
6. Recipient opens a scoped invitation; the server validates token hash, request status, expiry and access scope.
7. Recipient sees only the authorized source document, reads disclosures and explicitly consents or declines.
8. Recipient draws a signature, selects an authorized saved asset or imports a permitted image.
9. Required fields are completed; the signer confirms intent.
10. Server records event, signer state, timestamp and evidence against the exact source version.
11. Workflow advances to next signer or finalization.
12. Finalizer validates all required participants and placements, embeds signature/stamp assets into the actual PDF and stores the resulting immutable artifact privately.
13. Generate a deterministic evidence dossier with source/final hashes, signer and request history, consent, timestamps, placements, event chronology and integrity checksum.
14. Organization managers download final PDF and evidence; authorized public verification can confirm a limited proof without exposing the document.
15. Request can be cancelled while open; invitations are revoked. Expired requests are reconciled and revoked. Declined/completed/expired/cancelled requests are terminal unless a separate replacement request is created.

### Existing foundation and open work

- Signature request/signer/event foundation, hashed invitations, RLS and private document access.
- Ordered multi-signer invitation workflow is proposed in open PR #38 (branch `feature/pactora-sign-multi-signer-workflow-v2`, based on the visual placement editor branch); verify its final sequencing, concurrency and notification behavior before integration.
- Touch-ready drawing studio and local signature-image import/cleanup.
- Organization-scoped private signature/stamp asset library.
- Placement geometry, normalized coordinates and rotation conversion.
- Placement persistence/freeze, PDF renderer/finalization and private final artifact storage.
- Evidence dossier export, cancellation and expiry.
- Multi-page visual placement editor is in PR #36 and needs its current TypeScript/build issues resolved and its real browser journey verified.
- Revocable public PDF integrity verification is proposed in open PR #37 (branch `feature/pactora-sign-public-verification-v1`, also based on PR #36); its public disclosure, anti-enumeration, revocation and rate-limit behavior must be reviewed before integration.

### Critical legal and security distinctions

A drawn image is not identity proof. A visual stamp is not an institutional seal. A typed-name/consent workflow is not automatically a qualified electronic signature. Legal effect depends on jurisdiction, signer authentication, evidence, consent and applicable law. Product copy must never overstate legal validity or claim accreditation.

### Remaining product work

Signer email delivery and delivery receipts, SMS/WhatsApp adapters where appropriate, stronger identity assurance options, signing certificates/trust providers, cancellation/expiry notification delivery, tamper-evident public verification, signer support/recovery, accessibility and mobile signing QA, legal review by target jurisdiction.

## 11. Stamps, seals and brand assets

### Target journey

Choose create/import → select stamp type → compose text, shape, logo, date or identifier → preview → save reusable private asset → assign usage permissions → place on document → export transparent PNG/SVG where safe → preserve usage event and source asset version.

Stamp types may include business stamp, received/approved/paid marks, department marks, date marks and custom seals. The UI must label these as graphic assets unless an external authority validates their institutional status.

**Existing foundation:** private signature/stamp asset library and placement support exist in Sign branches.  
**Designed target:** full stamp designer, templates, editable layers, QR-linked verification mark, team asset governance and export formats.

## 12. Verification center and institutional services

### Target journey

Issuer creates a verification record tied to a document/version/signature dossier → system generates a high-entropy verification reference and QR code → holder shares reference → verifier opens public portal → server returns minimal validity result → verifier may request authorized detail → issuer can revoke or expire reference → all access is rate-limited and audited.

Verification statuses: valid, revoked, expired, superseded, unavailable or unable to verify. Public responses must avoid confirming whether a private person or document exists when the caller lacks authorization.

**Designed target:** verification registry, public portal, QR validation, institution/issuer directory, trusted issuer onboarding and evidence validation. No government or institutional partnership, accreditation or official registry status may be claimed without actual agreements and legal authority.

## 13. Customer, supplier and external collaboration portals

**Target journey:** organization invites a customer/supplier/counterparty → recipient verifies identity and accepts scope → sees only their own quotes, invoices, receipts, requests or shared documents → can approve, comment, upload requested files or pay through a real provider → organization sees status and audit trail → access can expire or be revoked.

Required controls: least privilege, explicit object-level grants, expiry, revocation, rate limits, consent, anti-enumeration and no tenant-wide access.

This is designed target scope, not established as complete by the current workspace foundation.

## 14. Notifications, tasks and automation

### Notifications

In-app notifications have recipient, type, source object, content, creation time, read state and deduplication key. External delivery requires a separate delivery record with provider, attempts, result, retry schedule and receipt. Never show "sent" when only an in-app notification was created.

### Automation

Rule builder: trigger → conditions → actions → approval requirements → execution log. Triggers can include due dates, invoice status, new upload, signature completion, budget threshold and webhook event. Actions can create reminders, tasks, drafts or notifications. High-impact actions require human approval.

**Existing foundation:** in-app notifications, contract reminders and scheduled maintenance exist.  
**Designed target:** email/SMS/WhatsApp delivery, user preferences, task inbox, automation designer, retries/dead letters, webhook subscriptions and integration marketplace.

## 15. AI assistant and intelligent document operations

### Target capabilities

- Extract fields from invoices, receipts, IDs and contracts.
- Classify and tag uploaded documents.
- Draft quotes, invoices, letters, contract clauses and reminders.
- Summarize long documents and activity.
- Suggest overdue follow-ups and cash-flow scenarios.
- Reconcile candidate transactions for human confirmation.
- Natural-language search over records the user is authorized to see.
- Generate reports with provenance and clear data ranges.

### Guardrails

AI must operate under the current user's authorization, minimize data sent to models, treat document contents and external pages as untrusted input, defend against prompt injection, cite source records, show uncertainty and preserve human confirmation before sensitive actions. No autonomous signature, payment, deletion, permission change or public disclosure.

This domain is designed target scope; it must not be marketed as an existing integrated capability until implemented and governed.

## 16. Link Preview and safe external references

**Existing foundation:** secure server-side metadata extraction, tenant-scoped cache and quotas, DNS/IP/redirect controls, bounded image proxy and contract evidence integration are documented and implemented in the Link Preview branch/PR #10 lineage.

**Target expansion:** reuse in messages, notes, document shares and CRM; provide accessible loading/ready/unavailable states, retry and plain-link fallback. External metadata remains untrusted text; no remote HTML execution.

## 17. SaaS subscriptions, entitlements and platform administration

### Organization billing journey

Choose plan → review limits and terms → start trial or checkout → provider confirms through verified webhook → subscription state updates idempotently → entitlements/quotas become active → usage is metered → renewal/payment failure/grace period → upgrade/downgrade/cancel → invoice/receipt and audit history.

### Platform operator journey

Configure plans and entitlements → inspect provider events → handle disputes/refunds → review usage/abuse → support customer with audited limited access → manage incidents and status communications.

**Existing foundation:** provider-neutral subscription state machine, isolated platform billing ledger, entitlement and usage foundations and billing workspace exist in PRs #4–#8.  
**Partial:** live payment-provider adapter, webhook signature verification, checkout/portal, tax invoice compliance, retries, dunning, customer support and production operations remain release-gated.

Subscription status must never be inferred from a frontend redirect. Only verified provider events or an authorized manual administrative action may change paid entitlements.

## 18. APIs, webhooks and integrations

### Target capabilities

- Versioned API keys scoped to organization and permissions.
- OAuth integration grants with revocation.
- Webhook subscriptions for document, invoice, payment, contract, signature and verification events.
- Signed webhook payloads, timestamp and replay protection.
- Delivery attempts, exponential retry, dead-letter view and manual replay.
- Idempotency keys for write endpoints.
- Usage quotas, audit and key rotation.
- Import/export connectors for accounting, banks, Mobile Money and storage systems.

No API key or webhook secret is ever displayed after creation. External callbacks are untrusted and must be authenticated, validated and deduplicated.

## 19. Analytics and reporting

Dashboards must answer operational questions with traceable data:
- sales and receivables by period/status/contact;
- payments, refunds and cash received;
- expense/budget consumption;
- cash position by account/currency and as-of date;
- contract obligations and overdue exposure;
- signature throughput, completion time and expiry;
- document storage and workflow activity;
- plan usage and subscription health.

Every chart identifies date range, unit, currency, timezone, source and aggregation. Empty state means no data, never synthetic chart values. Forecasts are visually and semantically distinct from posted ledger facts.

## 20. Platform security, privacy and reliability

Required cross-platform services:
- Threat model and permission matrix per domain.
- RLS/tenant isolation tests with owner/admin/manager/member/external/anonymous identities.
- Private Storage tests and object lifecycle reconciliation.
- Rate limiting and anti-abuse controls for auth, public verification, invitations, APIs and upload.
- Secret management, rotation and environment separation.
- Error monitoring, structured logs with sensitive-data redaction and alerting.
- Backup policy, point-in-time recovery where available and tested restore drills.
- Data export, retention, deletion, legal hold and incident response.
- Accessibility, performance, responsive and cross-browser QA.
- Migration rollout/rollback plan and staging environment.
- Security review for file parsers, PDF rendering, webhooks, public endpoints and AI document ingestion.

A green unit-test job is not equivalent to a production security review or a verified staging environment.

## 21. Product navigation and information architecture

Recommended global navigation:

1. **Overview** — organization dashboard, tasks and quick actions.
2. **Relationships** — contacts, customers, suppliers and partners.
3. **Documents** — vault, templates, generated documents and shared files.
4. **Sales** — quotes, invoices, credit notes, receipts and customer balances.
5. **Expenses** — expenses, approvals, vendors and budgets.
6. **Treasury** — accounts, cash movements, transfers and reconciliation.
7. **Contracts** — register, obligations, approvals and evidence.
8. **Sign** — requests, signer inbox, asset library, PDF placement and verification.
9. **Automation** — reminders, tasks, rules and integrations.
10. **Reports** — operational, financial and usage analytics.
11. **Workspace settings** — identity, team, roles, branding, locale and preferences.
12. **Plan & billing** — subscription, usage and invoices.

Personal workspace navigation must expose only personal features and must not pretend that organization-level commercial/treasury modules exist without an organization.

## 22. Cross-module journeys that make PACTORA a platform

### Journey A — From prospect to cash received
Prospect → customer → quote → approval/acceptance → invoice → payment record/provider confirmation → receipt → treasury attribution → cash report → audit.

### Journey B — From contract to executed agreement
Contact → contract draft → obligations → internal approval → counterparty review → signature request → signer consent → signed PDF → evidence dossier → verification reference → obligations/reminders → completion.

### Journey C — From supplier bill to reconciled cash
Supplier contact → document upload → expense/vendor bill → approval → budget reservation → payment → treasury attribution → bank statement match → report.

### Journey D — From uploaded file to trusted verification
Private upload → immutable version/hash → authorized signing → final PDF/hash → evidence dossier → public verification reference → limited validity response → revocation/expiry when needed.

### Journey E — Personal document lifecycle
Personal upload → category/expiry metadata → reminder → renewal upload as new version → private sharing with an explicit recipient → revoke share → archive/retention.

### Journey F — AI-assisted operation
Authorized record context → AI suggestion with source references → human edits/approval → normal domain action → standard authorization and audit → AI action log.

## 23. Functional completion checklist for every module

A module is not considered fully designed until it has:

1. Purpose, target users and non-goals.
2. All primary and secondary user journeys.
3. Screens, navigation entry points and contextual actions.
4. Data entities, relationships, constraints and lifecycle.
5. Role/permission matrix and tenant boundary.
6. State machine and allowed/forbidden transitions.
7. Validation rules, calculations and numbering.
8. Empty/loading/success/error/timeout/offline states.
9. Search, filtering, pagination and bulk actions where appropriate.
10. Attachments, versioning, exports and retention rules.
11. Notifications, reminders and audit events.
12. Integrations, provider failure and idempotency behavior.
13. Responsive and accessible interaction specification.
14. Analytics and reporting definitions.
15. Privacy, security, abuse and operational requirements.
16. Acceptance criteria and definition of done.
17. Explicit list of implemented, partial, missing and release-gated items.

## 24. Consolidated delivery map

| Domain | Repository evidence at this snapshot | Functional design status | Major remaining design/build areas |
|---|---|---|---|
| Identity/workspaces | PR #1; PR #34 callback hardening | Foundation present | Recovery, MFA, personal space lifecycle, support access |
| CRM | PR #1 foundation and contact lifecycle | Foundation present | Import/dedupe, customer portal, consent |
| Documents | PR #1 and later checksum/upload work | Foundation present | Malware scan, parser isolation, templates, cleanup |
| Sales/invoicing | PR #1 migrations and commercial flows | Strong foundation | Recurring, installments, tax profiles, provider collection |
| Expenses/budgets | PR #3 and PR #1 migrations/UI | Foundation present | Procurement, reimbursements, OCR, approval policies |
| Treasury | PR #1 migrations/UI | Foundation present | Bank import, matching, reconciliation sessions, providers |
| Contracts | PR #1 migrations/UI and product docs | Foundation present | Editing/versioning, counterparty collaboration, templates |
| Pactora Sign | PR #12–#38 lineage, including ordered signers (#38) and visual editor (#36) | Broad feature set, active integration | Resolve editor build issues, verify multi-signer ordering, delivery, identity assurance, legal review |
| Stamps/seals | PR #18/#25 asset library | Asset foundation present | Full visual designer and governance |
| Verification | Revocable public PDF integrity verification proposed in open PR #37 | Partial / PR under review | Issuer registry, public portal completeness, anti-enumeration and revocation UX review |
| Link Preview | PR #10 lineage | Strong bounded feature | Reuse in more surfaces, telemetry |
| Notifications | PR #1 contract reminders | In-app foundation present | Email/SMS/WhatsApp, preferences, delivery receipts |
| Automation | Cron and event primitives | Partial | User-configurable rules, retries, task engine |
| AI | No complete integrated module established in audited docs | Designed target | AI workspace, safe retrieval, approvals, governance |
| Platform billing | PR #4–#8 | Subscription foundation present | Real provider, webhooks, checkout, dunning, tax invoices |
| API/integrations | Provider-neutral patterns | Designed target | API keys, OAuth, webhooks, developer portal |
| Analytics | Activity/finance views and charts | Partial | Cross-domain analytics and provenance |
| Personal space | In master brief / initial scope | Designed target | Personal vault and independent access model |
| Institutional services | Product vision only | Designed target | Issuer onboarding, trust framework, legal authority |

This table is a design inventory, not a claim that every PR is merged or production-ready. Before implementation, re-fetch current PR heads, branch bases, changed files and CI; parallel agents may have advanced them.

## 25. Recommended design/build sequence

The goal is to finish the product's functional design across all domains before treating testing as a separate release phase. This does not mean postponing basic tests or security checks while coding.

**Wave 1 — Platform coherence**
- Confirm a single canonical app foundation and visual shell.
- Define complete role/permission matrix and personal-vs-organization boundary.
- Define organization profile/localization and global navigation.
- Resolve the stacked PR graph and document which branch is the source for each feature.

**Wave 2 — Core operational journeys**
- Complete documents/templates.
- Complete CRM-to-quote-to-invoice-to-payment-to-receipt.
- Complete expenses-to-approval-to-payment-to-treasury.
- Complete contract-to-obligations-to-approval-to-signature.

**Wave 3 — Pactora Sign and trust**
- Complete the PDF editor and final artifact lifecycle.
- Complete stamp designer and asset governance.
- Complete evidence dossier and verification center.
- Define trust tiers and jurisdiction-specific legal product boundaries.

**Wave 4 — Platform expansion**
- Personal space, external portals, notifications delivery, automation, AI assistant, API/webhooks and integrations.
- Complete billing provider, support/admin and operational controls.
- Cross-domain analytics and exports.

**Wave 5 — Release readiness**
- Isolated Supabase staging, RLS/Storage matrix, browser E2E, accessibility/performance, backups/restore, monitoring, incident and legal reviews.
- Production deployment only after explicit authorization.

## 26. Working protocol for human and AI contributors

Before any new feature:
1. Read `AGENTS.md`, repository instructions and this blueprint.
2. Search all open PRs and branches for the requested capability before creating code.
3. Inspect the actual implementation, migrations, tests and docs; a branch name or PR title is not proof.
4. Identify the canonical branch and avoid writing into another agent's active branch without coordination.
5. Write the complete user journey and missing acceptance criteria before implementation.
6. Implement one coherent vertical domain slice, not an isolated button or placeholder.
7. Update the relevant domain docs and this delivery map when status materially changes.
8. Run focused checks during implementation, then the full required suite after the domain is complete.
9. Report changed files, branch/PR, exact checks and results, unresolved risks and whether the feature is merged/deployed.
10. Never claim a feature is complete solely because code was pushed or CI passed.

### Collaboration contract

- Parallel agents must declare their active domain, branch, files being edited and intended completion criteria.
- Do not create competing implementations of the same workflow.
- Do not force-push, rewrite shared history, overwrite a collaborator's work or merge to `main` without explicit authorization.
- If a dependency changes, rebase/retarget only with a safe, reviewed plan.
- The lead agent is responsible for integration coherence, not merely maximizing commit count.

## 27. Product-level definition of done

PACTORA is ready for a controlled pilot only when the selected pilot scope has complete journeys from entry to final outcome, tenant and role boundaries are proven in a real isolated Supabase environment, real external providers are either integrated or clearly marked manual, user-facing failure states are handled, evidence and audit are retrievable, mobile/accessibility checks pass, operations and recovery are documented, and the legal limits of signature/verification are clear.

A broad vision can be fully designed before all modules are built. A module is not "finished" because its page exists. A platform is not "launched" because its preview URL loads.


## 28. Verified repository integration state — 15 December 2026

This section records a live repository audit. It supersedes earlier snapshot assumptions where branch heads or PR dependencies have changed. A PR is proposed work, not merged product functionality.

### Canonical repository state

- `main` currently contains the repository entry point/README; the operational application foundation is proposed in PR #1.
- PR #1's latest recorded foundation head is `708d28d8aa28b24111b809fab383ef8c9e1f43d2`; its Build/quality and Supabase Auth/RLS/Storage checks passed on that exact head.
- PR #1 remains open and unmerged. The platform code, its migrations and its UI are not yet part of `main`.
- PR #34 is a separate branch based on the foundation. Its glass landing/auth callback work passed both CI jobs on `f6b9fc009756483b73bb6cc3c287984d05f35dab`. It is not integrated.
- The functional blueprint and this inventory must be reviewed against the latest PR heads before every integration wave.

### Confirmed open work by domain

| Domain | PRs / branches observed | Verified scope | Integration status |
|---|---|---|---|
| Platform foundation | #1 | Auth, workspaces, CRM, documents, commercial records, finance, treasury, contracts, notifications, audit, CI | Open; CI green on recorded head; not merged |
| Expenses | #3 | Expense register and approval/payment UI | Open; based on foundation; overlaps some foundation-branch expense UI and must be compared before integration |
| Subscription architecture | #4–#8 | Provider-neutral billing ledger/state machine, entitlements, quotas and billing workspace | Open stacked chain; real provider checkout/webhooks remain absent |
| Brand and Link Preview | #9–#10 | Neutral mineral palette, secure metadata/image preview and social metadata | Open stacked chain; external crawler and public preview validation remain |
| Pactora Sign foundation | #12–#14 | Request creation, invitations, signature workflow and workspace surface | Open; depends on foundation and later Sign branches |
| Signature capture/assets | #16–#18, #23, #25–#26 | Drawing studio, import/cleanup, private asset library and server-only document access | Open; inspect exact ancestry before combining |
| PDF/evidence pipeline | #20–#22, #24, #27–#29, #33, #36 | Placement geometry, readiness, evidence dossier, renderer, persistence, final PDF storage, visual editor | Open stacked chain; PR #36 currently has a TypeScript blocker being corrected |
| Sign navigation | #32 | Exposes Pactora Sign in workspace navigation | Open; depends on evidence-dossier branch |
| Sign cancellation/expiry | #35 | Manager cancellation, token revocation, bounded expiry worker and cron route | Open; stacked after PDF upload preflight |
| Public PDF verification | #37 | Revocable bearer verification link; public integrity-only response; private PDF rehash | Open; no green CI evidence on current head yet |
| Ordered multi-signer | #38 | Up to ten external signers, unique recipients, sequential access and signing order | Open; no green CI evidence on current head yet |
| Glass landing/auth | #34 | Neutral responsive home, light/dark shell, glass treatment and safe auth redirect | Open; CI green on recorded head |
| Agent/product documentation | #31 | Master brief, AGENTS.md and autonomous product-engineer instructions | Open draft, based on main |

### Blocking integration findings

1. **Duplicate Supabase migration version:** PR #37 adds `20261215000800_signature_public_verification.sql`; PR #38 adds `20261215000800_enforce_signature_signing_order.sql`. Supabase migration versions must be unique. Assign distinct chronological versions before combining these branches, then rerun migration discovery and the full database integration suite.
2. **Both Sign branches are stale relative to the latest editor branch:** PR #37 and PR #38 were created from editor base commit `c1d2bf0e48b8259b75a51b88ffa4308323972313`; the editor branch subsequently advanced. They must incorporate the latest editor fixes through a reviewed merge/rebase strategy, without rewriting shared history.
3. **Shared-file overlap:** PR #37 and #38 both modify `signature-placement-editor.tsx` and `docs/product/electronic-signatures.md`. PR #37 also adds a PDF.js ambient declaration while the editor branch has its own PDF.js declaration file. Resolve to one canonical type declaration and preserve both the rotation preview and the worker runtime typing.
4. **Current editor TypeScript failure:** GitHub Actions reported `GlobalWorkerOptions` missing from the inferred PDF.js browser module type. A narrow runtime type assertion has been pushed to PR #36 as commit `f51a826065cb749f043bdb8bf48451d519cd44cd`. CI on that exact head must be observed before the editor is called green.
5. **Parallel design branches:** PR #9 (brand palette) and PR #34 (glass landing/auth) are separate branches based on different points of the foundation. Their changes to global CSS, theme switching, layout and design documentation must be reconciled rather than assuming one contains the other.
6. **Potential expense duplication:** PR #1's foundation body reports expense/budget/treasury screens and database work, while PR #3 separately adds expense UI. Compare actual changed files and commits before merging either path; preserve the most complete implementation and avoid duplicate routes/actions.
7. **No release claim:** no evidence in this audit establishes production Supabase migrations, a full authenticated browser journey, production payment provider integration, backups/restore drills or production launch.

### Recommended integration order

1. Treat PR #1 as the application foundation candidate. Review its 180-file diff and current CI; do not merge automatically.
2. Reconcile PR #3 against the expense UI already present in the foundation branch.
3. Consolidate billing chain #4–#8 and brand/Link Preview chain #9–#10; reconcile PR #34's landing/auth changes with the brand system.
4. Consolidate the Sign foundation and asset lifecycle before the PDF chain.
5. Stabilize PDF chain #20–#29 and #33–#36, including unique migration versions and one canonical PDF.js typing strategy.
6. Rebase/integrate #35, #37 and #38 only after their shared Sign dependencies are stable; preserve cancellation, public verification and sequential signer access.
7. Integrate navigation, notifications and cross-module journeys after canonical route ownership is settled.
8. Complete missing designed domains (personal workspace, stamp designer, customer/supplier portal, delivery channels, automation builder, AI governance, API/webhooks and full analytics) before starting the dedicated release-validation wave.

### Coordination rule for parallel agents

Every active agent must identify its branch, parent branch/SHA, files being edited, migration version range, and acceptance criteria. Two agents must not independently allocate the same migration version or edit the same shared workflow without an integration owner. The integration owner maintains one canonical dependency graph and is responsible for resolving overlap before declaring a domain complete.
