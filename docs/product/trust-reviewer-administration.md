# Trust Reviewer and Supervisor Administration

## Scope
Supervisor-only administration of existing Pactora accounts as platform reviewers and supervisors. The workflow does not create accounts, invite users, send email, or disable a user's Pactora authentication account.

## Reviewer lifecycle
- A supervisor supplies an existing auth user UUID and display name.
- The server confirms the account exists using the Supabase Auth Admin API.
- A SECURITY DEFINER RPC independently checks the service-role execution context, active supervisor grant, target auth account, and prevents self-management.
- Reviewer deactivation is blocked while active dossier assignments remain or while supervisor access is still active.
- Reactivation preserves the historical reviewer row and updates its display name.

## Supervisor lifecycle
- Only an active reviewer can be promoted.
- An active supervisor can grant or revoke another person's supervisor role.
- Self-promotion and self-revocation through this workflow are blocked.
- Revocation is rejected when it would leave zero active supervisors.
- Revoking supervisor access does not automatically deactivate the reviewer role.

## Audit and security
- Every effective role change creates an append-only governance event with actor, target, action, timestamp and bounded metadata.
- RLS is enabled and table privileges are revoked from public, anon and authenticated roles.
- RPC execution is granted only to service_role; RPCs re-check the active supervisor grant.
- No invitation email, auth account deletion, password reset, or actual auth-user suspension is performed.

## Operational requirements
- Existing account UUIDs must be obtained through a separately authorized process.
- At least one active supervisor must remain. The system intentionally has no self-service bootstrap or recovery backdoor.
- No migration is applied and no production accounts are modified by this code change.
