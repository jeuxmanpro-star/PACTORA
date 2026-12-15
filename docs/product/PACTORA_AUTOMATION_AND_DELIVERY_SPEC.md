# PACTORA — Notification, Task and Automation Engine

**Version:** 1.0 — 15 December 2026  
**Status:** Functional and technical acceptance specification; target behavior, not a claim of implementation.  
**Depends on:** `docs/product/PACTORA_FUNCTIONAL_BLUEPRINT.md`, the platform foundation and the existing in-app notification/contract-reminder primitives.  
**Scope:** One shared event-to-action engine for in-app notifications, external delivery, tasks, reminders and user-configurable automation.

## 1. Product contract

PACTORA must distinguish five things that are often incorrectly collapsed into one status:

1. **Business event:** something happened in a domain (invoice issued, payment posted, signer completed, obligation due).
2. **Notification intent:** a recipient should be informed.
3. **Delivery attempt:** a provider/channel was asked to deliver a message.
4. **Task or reminder:** a person is expected to perform work.
5. **Automation execution:** a rule evaluated an event and attempted configured actions.

Creating an in-app notification does not mean an email, SMS or WhatsApp message was sent. A provider accepting a request does not prove that a human read it. A task being created does not mean the task is complete. A timed-out automation action is not safe to repeat unless it is idempotent.

Every layer has its own durable record, state, audit trail and retry semantics. Domain transactions must not synchronously depend on a third-party messaging provider being available.

## 2. Actors and authorization

| Actor | Permitted scope |
|---|---|
| Workspace owner | Configure organization-wide notification defaults, channels, automation policies and delegated administrators |
| Workspace admin | Manage organization delivery settings, templates, rules and authorized recipients |
| Manager | Create/assign operational tasks and manage rules within delegated domains |
| Member | Manage personal preferences, read own notifications and work assigned tasks |
| External participant | Receive only explicitly scoped messages and complete only explicitly granted actions |
| Platform operator | Operate provider infrastructure and abuse controls; no routine access to tenant message content |
| System worker | Execute only a validated, tenant-scoped, permission-checked job |

Authorization must be evaluated at execution time as well as rule-creation time. A user losing membership, a task being reassigned or a share being revoked must prevent stale queued work from disclosing protected content.

## 3. Canonical event envelope

Every domain event consumed by the engine has a stable envelope:

- `event_id`: globally unique immutable identifier.
- `event_type`: versioned name such as `invoice.issued.v1`.
- `occurred_at`: server timestamp in UTC.
- `organization_id`: tenant scope, nullable only for explicitly personal events.
- `actor_user_id`: initiating actor, nullable for system events.
- `subject_type` and `subject_id`: primary domain record.
- `correlation_id`: groups one user journey across domains.
- `causation_id`: event or command that caused this event.
- `schema_version`: payload contract version.
- `payload`: minimal typed data; never include bearer tokens, private file URLs, secrets or full document contents.

The event is inserted transactionally with the domain mutation through an outbox pattern. A worker claims outbox records with a lease, processes them idempotently, records completion/failure and safely resumes after crashes. Consumers store a unique key on `event_id + consumer_name` to prevent duplicate side effects.

### Initial event catalog

| Domain | Event types | Eligible automation triggers |
|---|---|---|
| CRM | `contact.created`, `contact.updated`, `contact.archived` | create follow-up task; notify owner |
| Documents | `document.uploaded`, `document.version_created`, `document.shared` | request review; notify permitted collaborators |
| Sales | `quote.issued`, `quote.accepted`, `invoice.issued`, `invoice.overdue`, `credit_note.issued` | reminder; create task; send permitted notice |
| Payments | `payment.recorded`, `payment.failed`, `refund.recorded` | receipt workflow; reconciliation task |
| Expenses | `expense.submitted`, `expense.approved`, `expense.rejected`, `expense.payment_recorded` | approval task; budget notice |
| Treasury | `reconciliation.difference_detected` | assign investigation task |
| Contracts | `contract.approval_requested`, `obligation.due_soon`, `obligation.overdue`, `contract.completed` | reminder; escalate task |
| Sign | `signature.request_created`, `signature.signer_completed`, `signature.declined`, `signature.expired`, `signature.finalized` | notify manager; next-step task |
| Verification | `verification.created`, `verification.revoked` | issuer notice; internal audit task |
| Billing | `subscription.payment_failed`, `subscription.grace_started`, `subscription.suspended` | owner notice; billing follow-up |
| Platform | `usage.threshold_reached`, `security.alert_created` | admin notice; incident task |

The catalog is allow-listed. Arbitrary client-submitted event names must be rejected.

## 4. Data model

Use tenant-scoped relational records and strict RLS. Exact names can follow the repository's naming conventions, but the following semantics are mandatory.

### 4.1 Notification

Fields: id, organization_id or personal_scope_id, recipient_user_id, event_id, category, title, body, safe_action_reference, created_at, read_at, archived_at, dedupe_key, priority.

- The action reference identifies an internal route or object through a server-validated identifier, not an arbitrary URL.
- Notification content is a minimal summary; sensitive fields are loaded only after normal authorization.
- One recipient cannot query another recipient's notifications.
- Read/archived state is recipient-owned; deletion does not erase audit or delivery evidence.

### 4.2 Delivery message

Fields: id, organization_id, notification_id, recipient_ref, channel, template_key, locale, rendered_subject, rendered_body or encrypted payload reference, provider, status, idempotency_key, scheduled_at, expires_at, created_at.

Statuses: `queued`, `processing`, `accepted`, `delivered`, `delivery_unknown`, `retry_wait`, `failed_permanent`, `cancelled`, `expired`.

A channel adapter must map provider-specific states into this normalized vocabulary and preserve the raw provider event in a separately protected diagnostic record.

### 4.3 Delivery attempt

Fields: id, message_id, attempt_number, provider_request_id, started_at, finished_at, outcome, normalized_error_code, retry_after, provider_response_digest.

Never store provider credentials, full authorization headers or unnecessary provider response bodies. Attempt history is append-only.

### 4.4 Notification preferences

Preferences exist at user and organization level:
- enabled channels by category;
- quiet hours and timezone;
- locale;
- digest frequency;
- critical/security override policy;
- optional per-event opt-out where legally and operationally permitted.

Organization defaults are fallback values, not a mechanism to override a user's lawful opt-out. Security and legally required notices follow a separately documented policy. Marketing consent is separate from transactional notification preferences.

### 4.5 Task

Fields: id, organization_id or personal_scope_id, title, description, status, priority, creator_id, assignee_id, due_at, timezone, source_event_id, linked_object_type/id, created_at, completed_at, cancelled_at.

Statuses: `open`, `in_progress`, `blocked`, `completed`, `cancelled`. Reopening a completed task requires an explicit action and audit event. Tasks must retain their origin and linked business record even when a source record is archived.

### 4.6 Automation rule and version

Rule fields: id, organization_id, name, description, enabled, owner_id, current_version_id, trigger_type, created_at, updated_at.  
Version fields: immutable trigger configuration, condition tree, action list, approval policy, execution limits, created_by, created_at, published_at.

Editing a published rule creates a new version. Existing executions retain the exact version they used. Disabling a rule stops new runs and cancels not-yet-started actions where safe; it does not rewrite completed history.

### 4.7 Automation execution and action

Execution fields: id, organization_id, rule_id, rule_version_id, event_id, state, started_at, finished_at, correlation_id, failure_summary.  
Action fields: id, execution_id, ordinal, action_type, idempotency_key, state, attempt_count, output_reference, failure_code.

Execution states: `queued`, `evaluating`, `awaiting_approval`, `running`, `succeeded`, `partially_succeeded`, `failed`, `cancelled`, `expired`.

## 5. Notification lifecycle and channel delivery

### In-app

1. Domain event commits.
2. Notification consumer checks recipient eligibility and deduplication.
3. Notification is persisted.
4. UI badge/unread count updates from authorized server data.
5. Recipient opens, marks read or archives.
6. A deep link rechecks authorization when opened.

In-app notifications must work even if all external providers are down.

### Email

- Verify sender domain and configure SPF, DKIM and DMARC before production.
- Use provider templates or a controlled renderer with escaped variables.
- Suppress invalid, bounced and unsubscribed addresses according to policy.
- Record accepted, delivered, bounced, deferred and complained states when provider events support them.
- Email links are short-lived, single-purpose and revocable where they grant access; never include a long-lived bearer secret in a generic notification.
- Sensitive documents are linked through authenticated access, not attached by default.

### SMS

- Use only for concise transactional alerts, verification or explicitly consented use cases.
- Normalize phone numbers to E.164 and verify ownership where needed.
- Apply country-specific sender, consent, quiet-hour and anti-spam rules.
- Never include invoice details, personal identity data or signature content in plain SMS.
- Store provider message ID and delivery receipt where available.

### WhatsApp

- Use an approved Business Platform/provider integration and approved templates where required.
- Record opt-in, template category/version, locale and provider delivery state.
- Do not use unofficial automation or scrape consumer WhatsApp sessions.
- A fallback to SMS/email is allowed only when configured and permitted by consent/preferences.
- Never describe a message as delivered when only queued or provider-accepted.

### Channel fallback

Fallback is an explicit policy attached to a notification category, not an unconditional cascade. Example: critical operational alert may attempt email then SMS; an invoice marketing reminder may not switch to a channel without appropriate consent. Each channel gets a separate delivery record and idempotency key.

### Retry policy

- Retry transient network/provider errors with exponential backoff and jitter.
- Respect provider `Retry-After` and account-level rate limits.
- Do not retry invalid recipient, revoked consent, invalid template, permanent rejection or expired message.
- Cap attempts and total message age by category.
- Move exhausted messages to a dead-letter state with a safe operator replay path.
- Replay creates a new attempt against the same logical message and preserves original history.
- Duplicate provider callbacks are idempotent; out-of-order callbacks cannot regress a terminal state.

## 6. Tasks, reminders and escalation

### Creation sources

Tasks may be created manually, from a business workflow, from an approved automation or from a system reminder. Every generated task records its source and linked object.

### Assignment and collaboration

- Assignee must be an active member with access to the linked domain.
- Reassignment requires permission and creates an audit event.
- Task comments/attachments inherit task authorization and remain tenant-scoped.
- External participants can receive only purpose-built action requests, not internal organization tasks.
- Bulk assignment and completion must be atomic per validated batch; partial failures are reported explicitly.

### Due dates

- Store canonical UTC instants and the originating timezone.
- All-day deadlines store local date plus timezone, not an arbitrary midnight UTC.
- Daylight-saving transitions must not shift a user's intended local deadline.
- Reminder schedule is configurable (for example: before due, at due, after due) and deduplicated per task/recipient/offset.
- A task completed or cancelled before the reminder fires suppresses that reminder.

### Escalation

Escalation rules may reassign or notify a manager after an overdue interval, but must not silently change task ownership or perform a financial/legal action. Escalation policy is visible to members and audited.

## 7. Automation builder — user experience

### Rule builder screens

1. **Rules list:** name, status, trigger, owner, last execution, success rate and next scheduled evaluation.
2. **Trigger selector:** allow-listed event or schedule; show required permissions and sample payload.
3. **Condition builder:** typed fields, operators and validated values; nested AND/OR groups with bounded depth.
4. **Action builder:** create task, send notification, create draft, assign owner, request approval, or call an approved integration.
5. **Approval policy:** none for low-risk actions; named role/user approval for sensitive or externally visible actions.
6. **Test mode:** evaluate against a redacted sample event without executing side effects.
7. **Review and publish:** show scope, recipients, expected volume, channel cost, failure behavior and exact rule version.
8. **Execution history:** per-run result, action trace, timestamps, retry and approval details.
9. **Pause/disable:** immediate stop for new runs with clear treatment of in-flight work.

### Supported triggers for initial release

- Domain event from the allow-listed catalog.
- Scheduled date/time in an explicit timezone.
- Relative date to a supported record field (invoice due date, obligation due date, invitation expiry).
- Usage threshold crossing, emitted once per threshold/window.

No arbitrary SQL, raw JavaScript, shell command, URL fetch or user-defined code is allowed in the initial rule builder.

### Condition language

Support only typed, deterministic operators:
- equality/inequality;
- numeric comparisons;
- contains/starts-with for bounded text;
- is empty / is not empty;
- date before/after/within interval;
- membership in an allow-listed enum;
- boolean AND/OR with a maximum nesting depth and node count.

Missing data is not silently coerced to zero, false or empty string. Evaluation returns true, false or invalid; invalid conditions fail closed and produce a visible diagnostic.

### Initial action catalog

| Action | Behavior | Approval |
|---|---|---|
| Create task | Create idempotent task with assignee/due date | Manager policy |
| In-app notice | Create notification for authorized recipient | No, if recipient scope valid |
| Send email/SMS/WhatsApp | Queue through a configured provider and consent policy | Required for bulk/external campaign actions |
| Create draft | Create a non-issued quote/invoice/document draft | Manager or delegated policy |
| Request internal approval | Start an existing domain approval workflow | No additional approval beyond domain rules |
| Assign task/record owner | Change assignment within allowed domain | Policy-dependent |
| Webhook delivery | Emit a signed event to an approved endpoint | Admin config and endpoint verification |
| Escalate task | Notify manager and optionally reassign | Pre-approved policy only |

No automation action may directly post a payment, issue/refund money, sign a document, approve a contract, publish a public verification link, delete data or change permissions. It may create a draft or request human approval.

## 8. Execution safety, idempotency and concurrency

- Each event/rule-version pair has a unique execution key unless the rule explicitly allows repeated schedule windows.
- Each action has its own deterministic idempotency key.
- Workers claim work using atomic leases with expiry and heartbeat.
- Expired leases may be reclaimed; action side effects must remain idempotent.
- Database transactions are short; network calls happen outside the transaction.
- A worker records an intent before external calls and reconciles provider outcome afterward.
- If a provider times out after accepting a message, mark `delivery_unknown`, query provider status when possible, and avoid blindly creating a second logical message.
- Concurrency limits exist per tenant, provider, recipient and rule.
- Per-tenant quotas protect platform fairness; noisy tenants cannot starve all workers.
- Circuit breakers pause a failing provider and surface status without discarding queued work.
- A rule with excessive failure rate or volume can be automatically paused, with an audit record and owner notice.

## 9. Security and privacy

- RLS applies to notifications, tasks, rules, executions and tenant-visible delivery metadata.
- Service-role workers are isolated from browser code and accept only validated job identifiers.
- Worker authorization resolves the current tenant, rule owner and recipient access at execution time.
- External recipients are resolved from explicit grants and verified contact methods, not arbitrary addresses supplied in event payloads.
- Templates escape HTML and disallow unsafe remote content.
- Public URLs and secrets are never placed in notification text or logs.
- Provider credentials are encrypted in managed secret storage and are never returned to clients.
- Logs redact email/phone where not needed; provider payloads are access-controlled and retained only as long as necessary.
- Rate limits apply to rule creation, test runs, messages, recipient fan-out and manual replay.
- Anti-abuse controls include per-tenant caps, domain reputation monitoring, bounce/complaint suppression and emergency kill switches.
- Personal workspace notifications/tasks remain separate from organization scopes.
- Deletion/retention follows a published schedule while preserving required financial, legal and security audit records.

## 10. Failure and recovery matrix

| Failure | Required behavior |
|---|---|
| Provider unavailable | Keep message queued/retry_wait; in-app notice remains available |
| Provider timeout after submit | Mark delivery_unknown; reconcile before resending |
| Invalid recipient | failed_permanent; suppress future attempts until corrected |
| Consent withdrawn | Cancel queued external delivery; record suppression reason |
| User removed from organization | Cancel pending tenant content delivery unless an explicit lawful external grant remains |
| Rule edited during execution | Current run continues with immutable version; future events use published version |
| Rule disabled | Stop new runs; safely cancel not-yet-started actions |
| Worker crash | Lease expires; job is reclaimed; idempotency prevents duplicate effects |
| Duplicate/out-of-order callback | Deduplicate and prevent state regression |
| Dead-letter replay | Explicit authorized action; same logical message, new attempt, complete audit |
| Task linked record archived | Task remains visible to authorized assignee with archived-source indicator |
| Recipient opens stale deep link | Re-authorize; show safe unavailable state without leaking object existence |

## 11. Localization and accessible UX

- Templates are keyed by semantic event and locale, with a deterministic fallback chain.
- Currency, date, number and timezone formatting use the workspace/document context, not server locale.
- French is required for the initial Burkina Faso experience; English should be supported as the second product language. Additional language packs must not alter canonical event values.
- In-app content supports screen readers, keyboard navigation, focus management and reduced motion.
- Unread count is not conveyed by color alone.
- Delivery states use text labels and accessible status announcements.
- Notification center supports filtering by category, unread/read, date and linked module; pagination is cursor-based.
- Task board and list views have equivalent keyboard-accessible actions and a mobile-friendly layout.
- Quiet hours respect the recipient's configured timezone and documented critical-alert exceptions.

## 12. Observability and reporting

Tenant admins can see only their own aggregate operational data:
- queued/accepted/delivered/failed messages by channel;
- delivery latency and retry volume;
- bounce/complaint/suppression rate where available;
- task completion and overdue rates;
- automation run count, success/failure and action-level outcomes;
- estimated provider cost and quota consumption.

Platform operators see provider health, queue depth, error classes, abuse indicators and aggregate usage. Tenant message bodies and private payloads are not visible by default.

Every report states date range, timezone, channel, status definition and whether counts mean queued, provider-accepted or confirmed delivered. No synthetic success values.

## 13. API and integration contract

Internal domain events use a versioned schema registry. External webhooks:
- have a tenant-owned endpoint, event allow-list and secret version;
- sign the raw request body with HMAC-SHA256 and include timestamp and delivery ID;
- reject stale timestamps and support replay detection;
- retry with bounded exponential backoff;
- expose attempt history and manual replay to authorized admins;
- never send private file bytes or invitation bearer tokens;
- rotate secrets with an overlap window and explicit revocation.

Inbound provider callbacks must validate signatures, timestamp and event identity before state changes. Callback endpoints must be idempotent and must not trust a provider-supplied tenant ID without matching the stored provider resource.

## 14. Audit events

At minimum:
- `notification.created`, `notification.read`, `notification.archived`;
- `delivery.queued`, `delivery.attempted`, `delivery.accepted`, `delivery.delivered`, `delivery.failed`, `delivery.suppressed`, `delivery.replayed`;
- `task.created`, `task.assigned`, `task.updated`, `task.completed`, `task.reopened`, `task.cancelled`;
- `automation.rule_created`, `automation.rule_published`, `automation.rule_disabled`, `automation.execution_started`, `automation.execution_failed`, `automation.action_approved`, `automation.action_rejected`.

Audit events record actor/system identity, tenant, source, target, timestamp, outcome and correlation ID. They do not copy secrets or full message bodies.

## 15. Acceptance criteria

### Notifications
- [ ] A committed domain event creates at most one notification per recipient/dedupe key.
- [ ] Notification queries cannot cross personal/organization or recipient boundaries.
- [ ] Mark-read/archive affects only the current recipient's state.
- [ ] A deep link rechecks access and never grants access by possession of a notification.
- [ ] Provider outage does not prevent in-app notification creation.

### Delivery
- [ ] Each channel has independent queued/attempt/provider states and auditable attempts.
- [ ] UI distinguishes queued, provider-accepted, delivered, unknown and failed.
- [ ] Retries are bounded, jittered and respect provider retry hints.
- [ ] Duplicate and out-of-order provider callbacks do not duplicate or regress state.
- [ ] Consent withdrawal and recipient suppression stop queued sends.
- [ ] Secrets and bearer tokens never appear in client responses, notification bodies or logs.
- [ ] A provider timeout cannot create an uncontrolled duplicate send.

### Tasks
- [ ] Tasks are scoped to a personal space or organization and assigned only to eligible users.
- [ ] Due dates preserve intended local time across timezone/DST boundaries.
- [ ] Completion/cancellation suppresses pending reminders.
- [ ] Reassignment, reopening and terminal changes are audited.
- [ ] Archived linked records do not erase task history.

### Automation
- [ ] Only allow-listed versioned triggers and typed conditions can be published.
- [ ] A published rule version is immutable and execution history references it.
- [ ] Test mode produces no side effects.
- [ ] Event/rule/action idempotency prevents duplicate tasks or messages.
- [ ] High-impact actions are unavailable or require explicit human approval.
- [ ] Rule disable/pause prevents new executions and safely handles in-flight work.
- [ ] Invalid conditions fail closed and produce actionable diagnostics.
- [ ] Tenant quotas and provider circuit breakers protect platform stability.

### Operations
- [ ] Workers recover after crash/lease expiry without duplicate side effects.
- [ ] Dead-letter replay is permission-checked and audited.
- [ ] Provider health and queue depth are observable without exposing tenant content.
- [ ] Backup/restore includes queue, outbox and execution consistency.
- [ ] Staging verifies real provider callbacks before production credentials are enabled.

## 16. Delivery sequence

1. **Foundation:** canonical event catalog, transactional outbox, idempotent consumer and in-app notification center.
2. **Task engine:** assignment, due dates, reminder scheduling, audit and personal/organization scope.
3. **Email adapter:** domain verification, templates, delivery callbacks, bounce suppression and retry.
4. **Automation v1:** allow-listed event triggers, typed conditions, task/in-app/email actions, immutable versions and approval gates.
5. **SMS adapter:** country-aware sender and consent policy, delivery receipts and quotas.
6. **WhatsApp adapter:** approved provider, templates, opt-in and delivery callbacks.
7. **Operations:** dead-letter console, provider health, cost/usage dashboards, circuit breakers and incident controls.
8. **External webhooks:** signed outbound events, verified inbound callbacks, replay protection and developer documentation.

Each phase is a vertical slice with its own schema, RLS, UI, tests and operator runbook. Do not present future channel adapters or automation actions as available before their real provider and failure paths are implemented.

## 17. Explicit non-goals for the first release

- No arbitrary user code, SQL, shell commands or unrestricted URL-fetch action.
- No autonomous payments, refunds, signatures, contract approvals, public publishing or permission changes.
- No marketing campaigns or bulk messaging without separate consent, unsubscribe, sender reputation and legal compliance controls.
- No unofficial WhatsApp automation.
- No claim that provider acceptance proves human receipt or reading.
- No notification deep link that bypasses domain authorization.
