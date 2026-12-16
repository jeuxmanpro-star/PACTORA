# Documents module — authorization test matrix

Run these checks against an isolated Supabase/PostgreSQL environment with the Storage schema and realistic authenticated JWT claims. Do not treat mocked unit tests as proof of RLS behavior.

| Scenario | Expected result |
| --- | --- |
| Active member reads a document in own organization | Allow |
| Active member reads a registered version in own organization | Allow |
| User from another organization reads by known document UUID | Deny |
| User from another organization reads by known storage object key | Deny |
| Suspended member reads document or storage object | Deny |
| Member uploads beneath an existing document in own organization | Allow |
| Member uploads beneath a document in another organization | Deny |
| Member uploads beneath a nonexistent document | Deny |
| Version row references an object that does not exist | Deny at trusted upload orchestration boundary |
| Version row points to a different tenant/document path | Deny |
| Client updates or deletes a version row | Deny |
| Client deletes or replaces a stored object | Deny |
| Creator or manager archives a document | Allow |
| Ordinary member archives another user's document | Deny |
| Archived document object is downloaded | Deny |
| Unregistered uploaded object is downloaded | Deny |
| Anonymous user reads any private document object | Deny |

## Required test setup

- At least two organizations with users A and B and a third suspended membership.
- Set JWT subject/role claims as Supabase does in production.
- Exercise SQL table policies and Storage API policies separately.
- Assert both positive and negative outcomes; a successful insert alone does not prove tenant isolation.
- Record the database/storage version and migration revision used by the test run.


## Archive and restoration lifecycle

| Scenario | Expected result |
| --- | --- |
| Authorized creator or manager archives an active document | Allow; database sets `archived_at`; append `document.archived` |
| Caller changes `archived_at` without changing status | Reject in database trigger |
| Caller changes status between unsupported values | Reject in database trigger and status constraint |
| Archived document is downloaded through the signed-download route | Deny because registered-object Storage policy requires active document |
| Authorized creator or manager restores an archived document | Allow; database clears `archived_at`; append `document.restored` |
| Restored document exposes its previously registered versions | Allow to current active organization members; version rows and objects remain unchanged |
| Non-creator ordinary member restores another user's document | Deny by server authorization and document update RLS |
| Suspended member attempts archive or restore | Deny by active-membership checks and RLS |
| Restore races with another lifecycle transition | At most one conditional update succeeds; stale transition returns a conflict message |

Restoration is a metadata state transition only. It must never create a new version row, alter a checksum, change a storage path or delete an archived object.

## Document center discovery and pagination

| Scenario | Expected result |
| --- | --- |
| Active member searches a title in own organization | Return matching metadata only |
| Member supplies a known document UUID or title from another organization | No cross-tenant result |
| Suspended member opens the document center | No document metadata or private object access |
| Search includes wildcard characters or oversized input | Input is normalized and bounded; query remains tenant-scoped |
| Unknown status/type/sort query values are supplied | Safe defaults are used; no privilege expansion |
| User changes page number while preserving filters | Only the requested organization-scoped page is returned |
| Archived item appears in search results | Metadata visible to authorized member; download remains denied |
| Search is empty | Paginated organization-scoped results only; never global results |

The search interface is not an authorization boundary. RLS and the authenticated download route remain authoritative even if query parameters are forged.
