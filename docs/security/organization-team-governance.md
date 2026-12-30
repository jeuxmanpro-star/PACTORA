# Organization team governance and invitation flow

## Scope

The organization team area is available to active owners and administrators at `/app/[organizationId]/team`. It provides:
- A roster of current organization memberships.
- One-time invitation links for manager, member and viewer roles.
- Seven-day invitation expiry.
- Invitation revocation.
- Role changes among manager/member/viewer.
- Member suspension and reactivation.
- Audit events for invitation creation/acceptance/revocation and membership changes.

The product does not send invitation email automatically yet. An administrator copies and transmits the generated link using an external channel.

## Invitation security

- The server generates 32 cryptographically random bytes and encodes them as base64url.
- Only the SHA-256 digest is stored in `organization_invitations.token_hash`; the raw token is returned once in the invitation URL.
- The digest is unique and constrained to 64 lowercase hexadecimal characters.
- Invitations are bound to a normalized email address and a specific organization.
- The acceptance RPC requires an authenticated Supabase user whose JWT email exactly matches the invited address.
- The invitation is locked during acceptance and can transition from pending to accepted only once.
- The token is rejected if revoked, expired, malformed, already accepted, or used by a different email.
- The acceptance page is dynamic and marked no-index/no-follow.
- The token is not written to audit metadata.

## Membership governance

- Only active organization owners/admins can create or revoke invitations or change member access.
- Invitations cannot grant owner or administrator privileges.
- The management RPC cannot modify the current administrator's own membership.
- Existing owner/admin memberships are protected from this UI and RPC.
- The current workflow can change manager/member/viewer roles and active/suspended status.
- A suspended membership cannot be silently reactivated by accepting a new invitation; an administrator must explicitly reactivate it.
- Membership and invitation changes are written to the append-only organization audit stream.
- Profile display names are visible only to authenticated users who share an active organization with that profile.

## Role permission matrix

| Capability | Owner / Admin | Manager | Member | Viewer |
|---|---:|---:|---:|---:|
| Read organization data | Yes | Yes | Yes | Yes |
| Invite / revoke invitations | Yes | No | No | No |
| Change member roles / suspend members | Yes | No | No | No |
| Create contacts | Yes | Yes | Yes | No |
| Update / archive contacts | Yes | Yes | No | No |
| Create and upload documents | Yes | Yes | Yes | No |
| Edit own private document metadata | Yes | Yes | Yes | No |
| Issue sales documents | Yes | Yes | No | No |
| Record invoice payments | Yes | Yes | No | No |
| Read audit activity | Yes | No | No | No |

The role-aware `can_edit_org` helper allows active owner/admin/manager/member roles and excludes viewers. The existing `can_manage_org` helper remains restricted to owner/admin/manager. A database trigger also protects the SECURITY DEFINER sales-document creation RPC, so a viewer cannot bypass the direct-insert RLS policy by calling the RPC.

## Database boundaries

The migration creates `organization_invitations`, a unique pending-invitation index, RLS read policy for administrators, and SECURITY DEFINER RPCs with pinned search paths:
- `create_org_invitation`
- `accept_org_invitation`
- `update_org_member`
- `revoke_org_invitation`

The browser cannot insert, update or delete invitation records directly. Membership mutations are performed through the guarded RPCs rather than direct table writes.

## Explicit limitations and release gates

- Email delivery, resend automation and bounce handling are not implemented; invite URLs must be transmitted manually.
- Owner transfer and administrator promotion/demotion require a separate multi-step governance workflow and are intentionally not offered here.
- There is no invitation rate limiting at the database edge yet. Apply infrastructure-level rate limits before public production use.
- Expired invitation rows remain in pending state until replaced or revoked; acceptance checks the expiry timestamp. A scheduled cleanup job should mark and purge expired rows under an audited retention policy.
- The SQL migration has passed the repository's static migration guard and CI build checks, but has not been applied to a live Supabase project or exercised against PostgreSQL in this work session.
- Required integration matrix: owner/admin/manager/member/viewer; correct and incorrect invite email; expired/revoked/replayed token; suspended member; cross-tenant organization ID; concurrent acceptance; admin self-change; protected owner/admin roles; profile visibility across unrelated organizations.
- Verify the configured Supabase redirect allow-list and `NEXT_PUBLIC_APP_URL` for each deployment environment.

## Organization settings and regional preferences

Active owners and administrators can configure the organization at `/app/[organizationId]/settings`:
- Display name and optional legal name.
- Professional contact email and phone.
- Business address, city, region and postal code.
- ISO country and currency codes.
- IANA time zone and locale preference.

The browser submits settings through `update_organization_settings`; it does not receive direct table-update privileges for these fields. The SECURITY DEFINER RPC verifies an authenticated active owner/admin, validates the supplied object and time zone against PostgreSQL's time-zone catalog, locks the organization row, and writes an audit event containing only the names of fields that actually changed (not their values).

The organization currency is preselected when creating a new commercial document. The configured time zone determines the default issue date, and the locale preference controls month labels in the activity chart. The broader workspace interface is still French; a complete interface translation system is a separate release task.

The settings migration has passed the static migration contract check and repository CI when reported, but has not been applied to a live Supabase database or integration-tested against PostgreSQL. Validate administrator/member access, malformed settings, valid/invalid time zones, unchanged submissions, and audit immutability before production.
