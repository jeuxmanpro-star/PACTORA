# Trust Security Intelligence

## Delivered scope
- Immutable security ledger sourced from reviewer/supervisor governance events and dossier assignment events.
- Deterministic severity: supervisor grant/revocation is critical; reviewer deactivation and reassignment are high; release is warning; ordinary assignment and reviewer changes are informational.
- Unique source identity prevents duplicate ledger records when source events are replayed.
- Separate append-only incident updates support acknowledgement, resolution and reopening without mutating original evidence.
- Supervisor-only SQL RPCs revalidate the active supervisor and service-role execution context.
- Server-side filters and pagination cover a maximum 90-day window and 10–50 events per page.
- Explainable operational signals detect reassignment bursts, privilege-change bursts and active assignments overdue by more than 24 hours.

## Extended telemetry coverage
- Private institutional evidence access is recorded as granted or denied. Access requires an active reviewer and an active assignment to that exact document; actor, organization and document references are recorded only after those references are trusted. Signed URLs and storage paths are never copied into the ledger.
- Provider callback outcomes record accepted normalized decisions, rejected payload/signature/schema attempts, event-ID conflicts, idempotent replays, submitted-profile mismatches and persistence failures. The request body is streamed with a strict 32 KB cap before parsing. Raw request bodies, provider subjects, callback IDs and signatures are excluded.
- Institutional evidence review events are mirrored automatically from the append-only document event stream, including accepted, rejected, information-requested and expiry decisions.
- New explainable 24-hour signals cover repeated private-evidence access denials, provider signature/schema rejects, provider event-ID conflicts and idempotent callback replays.

## Data minimization
The ledger stores actor/target IDs, organization/document references, source event identity, a controlled event code, severity and allowlisted metadata only. It does not copy free-form assignment reasons, legal identifiers, provider payloads, file contents, signed URLs, invitation tokens, IP addresses or secrets.

## Access model
Tables have RLS enabled and browser-role privileges revoked. SECURITY DEFINER RPCs are executable only by service_role, require an active platform supervisor for supervisor views and incident actions, pin search_path, validate query windows and action values, and return bounded records. Application telemetry accepts only a fixed event-code set, assigns severity server-side, and stores a strict metadata allowlist.

## Limitations
- Telemetry is operational and best-effort: a telemetry write failure does not grant or deny evidence access and does not change a webhook response.
- Unassigned evidence requests return the same not-found response as missing resources. Assignment is checked before version lookup; untrusted document identifiers are not copied into denial events.
- Webhook attempts rejected before the persistence layer are logged only when the service-role client is available.
- Signals are deterministic operational heuristics, not an AI fraud score or proof of malicious activity.
- No external alerts, email, SMS, background scheduler, SIEM export or IP geolocation.
- No migration has been applied to any live database; no production reviewer or supervisor records were changed.

## CI root-cause repair
The PostgreSQL and disposable Supabase integration failures were traced to a malformed, interleaved SQL body in the signature placement-readiness migration. The invitation-token regular-expression condition had been cut off before the following function declaration. The migration was reconstructed as ordered, complete PL/pgSQL definitions. The signer-state trigger also enforces the verified-private-PDF session marker, and the integration suite attempts a direct service-role table update that must be rejected.

## Current validation
CI validation is tracked against the exact head SHA in the associated pull request. A green PostgreSQL, Supabase Auth/RLS/Storage, typecheck, lint, unit-test and production-build result is required before merge.
