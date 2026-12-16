# Trust Command Center

## Purpose
A supervisor-only global dashboard for institutional verification: portfolio counts, document and latest trust-assessment status distributions, reviewer workload, 30-day completion metrics, and the latest reassignment events.

## Access and data handling
- The route checks the authenticated user against an active `platform_verification_supervisors` grant.
- The snapshot RPC is executable only by `service_role` and independently rechecks the supervisor grant.
- The RPC returns aggregates plus at most 25 reassignment records. It does not return private evidence files, signed URLs, legal identifiers, or raw provider payloads.
- Reviewer workload is aggregated in SQL rather than downloading all assignment rows to the browser.

## Metric definitions
- Active and overdue assignments use the current assignment state and due timestamp.
- Completed in 30 days counts assignments completed in the trailing 30-day window.
- Average completion hours is measured from assignment to completion for those completed assignments, excluding negative durations.
- Trust status counts the latest assessment per organization, not every historical assessment.
- Reassignment history shows the latest 25 inbound reassignment events and their recorded reason.

## Limits
- This is operational reporting, not legal validation or a KYC/KYB determination.
- SLA escalation generation remains manual; no scheduler or external notifications are introduced.
- Supervisor grants remain provisioned out-of-band. This route does not create or revoke privileged roles.
- No migration is applied and no production data is processed by this change.
