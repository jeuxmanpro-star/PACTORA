# Database authorization validation plan

The initial migration establishes the first policy layer. It is not sufficient evidence for production readiness until these cases are exercised against a real Supabase/PostgreSQL test project.

## Test identities

Create two users in separate organizations:

- User A: owner of Organization A
- User B: member of Organization A
- User C: owner of Organization B
- Anonymous caller: no authenticated session

## Required assertions

| Operation | A (owner) | B (member) | C (other tenant) | Anonymous |
| --- | --- | --- | --- | --- |
| Read own profile | Allow | Allow | Allow | Deny |
| Read Organization A | Allow | Allow | Deny | Deny |
| Update Organization A name/slug | Allow | Deny | Deny | Deny |
| Read Organization A memberships | Allow | Allow | Deny | Deny |
| Read Organization A audit logs | Allow | Deny | Deny | Deny |
| Insert/update/delete audit logs from client | Deny | Deny | Deny | Deny |
| Create an organization through RPC | Allow | Allow | Allow | Deny |

## Additional abuse cases

- A caller substitutes Organization B's UUID in every request.
- A suspended membership attempts to read the organization.
- A member attempts to update their own membership role to owner.
- A member attempts to change `organizations.created_by`.
- A caller submits malformed, duplicate or oversized organization slugs/names.
- A user attempts to update another user's profile.
- A caller attempts to invoke privileged RPCs without an authenticated identity.

## Exit criteria

- Every assertion above is automated against the migrated schema.
- Tests run in CI against an isolated database.
- Storage policies are tested independently before private document uploads are enabled.
- A reviewer verifies SECURITY DEFINER ownership, grants, search paths and function execution privileges.
