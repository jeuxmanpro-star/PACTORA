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
