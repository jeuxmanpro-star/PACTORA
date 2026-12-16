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

## Classification metadata

| Scenario | Expected result |
| --- | --- |
| Document creator updates folder, reference and tags | Allow; audit event is recorded |
| Active owner, administrator or manager updates classification metadata | Allow |
| Ordinary member edits another user's classification metadata | Deny |
| Suspended member updates classification metadata | Deny |
| Client attempts to update document version metadata through this workflow | Deny; version rows remain immutable |
| More than 12 tags or a tag longer than 32 characters | Reject at application and database validation boundary |
| Folder name longer than 80 characters or reference longer than 64 | Reject |
| Search/filter in the library | Only organization-scoped rows already authorized by RLS are considered |

## Contract evidence backlinks

| Scenario | Expected result |
| --- | --- |
| Active owner/admin/manager opens a private document referenced by contract evidence | Show only evidence rows for the same organization and exact document ID; link to the corresponding contract |
| Ordinary member or viewer opens a private document with contract evidence | Do not expose contract/evidence metadata; contract evidence remains protected by manager-only RLS |
| A contract evidence row belongs to another organization | Never appears in the current document detail view |
| A document is archived after being attached as evidence | Keep the historical reference visible to managers; downloads remain denied by the archived-document Storage policy |
| The contract/evidence lookup fails | Fail closed and show a neutral load warning; do not expose raw database errors |

## Commercial document attachments

| Scenario | Expected result |
| --- | --- |
| Active owner/admin/manager links an active private file with a registered version to a same-organization sales document | Allow through the manager-authorized RPC; append one audit event |
| Ordinary member/viewer attempts to create a commercial file link | Deny with insufficient privilege |
| File belongs to another organization, is archived, or has no registered version | Reject |
| Sales document belongs to another organization or is void | Reject |
| Same file is linked again to the same sales document with the same purpose | Return the existing relationship; do not create a duplicate or duplicate audit event |
| A linked file is archived later | Preserve the relationship and metadata; private download remains suspended |
| A linked file is opened by a current organization member | Show only organization-scoped links and document metadata under RLS |
| Client attempts to update or delete a relationship | Deny; relationship history is append-only |

The relationship table intentionally has no authenticated insert, update or delete grants. Creation is possible only through the audited security-definer RPC; its database trigger rejects any subsequent update or deletion, including from a privileged database session.
