# Security Incident Management

## Operational workflow
- Supervisors convert a security-ledger event into a case with a bounded title and summary. The source event can belong to only one incident; retries return the existing incident.
- Incidents carry the source severity, organization scope, accountable active supervisor, and a deterministic response target: critical 4 h, high 24 h, warning 72 h, informational 120 h.
- Lifecycle: open → triaged → investigating → contained → resolved → closed. A resolved incident may return to investigation with an auditable reason; closure is allowed only after resolution.
- Reassignment is limited to active platform supervisors. Notes and every state/owner transition are append-only timeline entries.
- Evidence association stores only the institutional document ID within the same organization. It does not copy file contents, storage paths, signed URLs or private metadata. Access to a document must still pass the existing evidence-access route and assignment checks.
- Supervisor views use service-role-only SECURITY DEFINER RPCs, revalidate the active supervisor on every call, and return bounded pages and timelines.
- SLA state is derived from the due timestamp (on track, due soon, overdue, stopped). A supervisor may record a manual SLA recalculation; no scheduler, email, SMS or automatic escalation is claimed.

## Data protection and limitations
- Browser roles receive no direct table privileges. Incident, source-link, evidence-link and timeline tables have RLS enabled; source links, evidence links and timeline are append-only.
- Incident summaries and notes are deliberately length-bounded. Do not enter passwords, tokens, raw provider payloads, personal identifiers or document contents.
- A linked document reference does not grant access to the document. Every later read must independently reauthorize the supervisor/reviewer and organization scope.
- This is an operational case-management layer over the currently instrumented trust/security events, not platform-wide SIEM coverage, automated incident response, a fraud determination or a legal compliance certification.
- No live database migration, production role change, external notification or deployment is performed by this change.
