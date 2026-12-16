# Trust Security Intelligence

## Delivered scope
- Immutable security ledger sourced from reviewer/supervisor governance events and dossier assignment events.
- Deterministic severity: supervisor grant/revocation is critical; reviewer deactivation and reassignment are high; release is warning; ordinary assignment and reviewer changes are informational.
- Unique source identity prevents duplicate ledger records when source events are replayed.
- Separate append-only incident updates support acknowledgement, resolution and reopening without mutating original evidence.
- Supervisor-only SQL RPCs revalidate the active supervisor and service-role execution context.
- Server-side filters and pagination cover a maximum 90-day window and 10–50 events per page.
- Explainable operational signals detect reassignment bursts, privilege-change bursts and active assignments overdue by more than 24 hours.

## Data minimization
The ledger stores actor/target IDs, organization/document references, source event identity, a controlled event code, severity and allowlisted metadata only. It does not copy free-form assignment reasons, legal identifiers, provider payloads, file contents, signed URLs, invitation tokens, IP addresses or secrets.

## Access model
Tables have RLS enabled and browser-role privileges revoked. SECURITY DEFINER RPCs are executable only by service_role, require an active platform supervisor, pin search_path, validate query windows and action values, and return bounded records. The UI independently verifies the authenticated session and active supervisor grant.

## Limitations
- Source coverage in this iteration is governance and reviewer assignment events only. It does not yet log provider webhook failures, private file reads, authentication denials or every review decision.
- Signals are deterministic operational heuristics, not an AI fraud score or proof of malicious activity.
- No external alerts, email, SMS, background scheduler, SIEM export or IP geolocation.
- No migration has been applied to any live database; no production reviewer or supervisor records were changed.
