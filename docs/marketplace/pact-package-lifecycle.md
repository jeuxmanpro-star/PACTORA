# Marketplace Pact package lifecycle

## Publication and releases

A marketplace listing identifies one community package. Every published release is stored as an immutable `.pact` object under:

`<publisher-organization-id>/<package-id>/<semver>.pact`

The `marketplace_pact_package_versions` table records the release version, storage path, SHA-256 digest, byte length, publisher and release notes. The listing row points to the current release. A new release is validated by Pactora's native package parser before upload; the database RPC checks publisher authority, SemVer shape, scoped storage path, digest and size before advancing the listing.

## Installation tracking

Installing a listing creates:
- a normal Pactora vault document;
- its first native `document_versions` entry, retaining the original `.pact` file;
- an `organization_marketplace_pact_installs` record linking organization, listing and vault document, including the installed release and digest.

The marketplace catalog compares that installed release with the listing's current release and exposes an update action when they differ.

## Safe update behavior

An update downloads the exact current release recorded in the release history, verifies byte length and SHA-256, and reparses the package. Before adding it to the vault, the API compares the latest vault document version's digest with the digest last installed from the marketplace.

- If they match, no local document-version change is detected. The update is appended as a new `document_versions` entry; earlier versions remain available.
- If they differ, Pactora stops the automatic update with HTTP 409. This protects a locally modified document from being silently replaced. The user must preserve their edits and install the new resource separately or merge changes manually.

The install-tracking row is advanced only through the `advance_marketplace_pact_install` security-definer RPC. The RPC verifies organization membership, the published release digest and the newly created vault version. Authenticated users cannot directly update tracking rows.

## Current scope

This lifecycle tracks one installed vault document per install record. It does not yet perform semantic three-way merges of document elements, synchronize edits back to the marketplace, or support automatic updates of paid entitlements. Those require a future explicit merge model and commerce/entitlement layer.

## Creator storefronts

A creator account can maintain one public marketplace profile with a stable slug, display name, short biography and optional HTTPS website. The profile is keyed to the authenticated account, not to an organization, so the same creator identity can be shown across packages published by different organizations.

The marketplace links each listing to its creator profile when one exists. The storefront lists only that creator's currently published packages and aggregates their installation count. Profile reads are available to authenticated marketplace members; writes are restricted by row-level security to the profile owner. The workspace API additionally requires an active organization manager.

Creator profiles do not expose email addresses, authentication metadata or private organization data. A creator can update the display name and biography without changing the stable storefront URL.


## Community trust and moderation

Marketplace members can report a published package with a reason and optional context. The server validates the active organization membership; database policies independently ensure that the reporter is authenticated, is not the package publisher, and reports a currently published resource. An open report is unique per reporter and target, preventing repeated active reports from flooding the queue.

Platform moderation is separate from organization management. The `marketplace_moderators` table is intentionally not writable by authenticated clients; only a trusted service-role administrator can provision moderator accounts. The `is_marketplace_moderator()` security-definer helper gates the moderation queue and its audit history. Do not assign moderation privileges through organization roles or user-editable profile metadata.

Moderators can take a report into review, hide a package from the public catalog, hide a reported review, restore an eligible hidden target, or close a report. Decisions run through `moderate_marketplace_pact_report` in one database transaction and append a `marketplace_pact_moderation_events` audit record. Hiding a package changes its catalog status to `unlisted`; it does not delete the package object, release history, or vault copies already installed by users.

Before opening the moderation workspace in a new environment, provision at least one trusted moderator through a privileged administrative process:

```sql
insert into public.marketplace_moderators (user_id, granted_by)
values ('<auth.users UUID>', '<granting-admin UUID>')
on conflict (user_id) do nothing;
```

The moderation table is not exposed for self-service role assignment. Moderator provisioning and revocation must be audited operationally.
