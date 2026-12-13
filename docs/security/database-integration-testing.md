# PostgreSQL migration and security integration tests

The CI pipeline now provisions an ephemeral PostgreSQL 16 service and applies every file in `supabase/migrations` in lexicographic order. It uses a deliberately small compatibility fixture for the Supabase interfaces referenced by these migrations:

- `auth.users`, `auth.uid()` and `auth.jwt()`;
- the `authenticated`, `anon` and `service_role` database roles;
- `storage.buckets`, `storage.objects` and `storage.foldername()`.

This fixture is only a migration/RLS test harness. It is not the Supabase Auth server, PostgREST, Realtime, Edge Functions or the production Storage service.

## Run locally

A PostgreSQL 16 server and `psql` client are required:

```bash
PGHOST=127.0.0.1 PGPORT=5432 PGUSER=postgres PGPASSWORD=postgres PGDATABASE=postgres npm run test:db
```

The test expects an empty disposable database. It creates roles and schemas and applies the repository migrations. Do not point it at a shared or production database.

## Current assertions

The test applies all migrations and checks:
- Auth profile bootstrap and organization creation.
- One-time invitation creation and acceptance using the invited email.
- Viewer denial for settings changes and document creation.
- Cross-tenant organization visibility denial for an unrelated identity.
- Administrator settings update and audit metadata that records changed field names rather than the new organization values.
- No duplicate audit event for an unchanged settings submission.
- Promotion to member and successful member document creation.
- Private Storage object visibility only after a matching document version is registered.
- Authenticated clients cannot write directly to the append-only audit log.

## Limits

This fixture validates PostgreSQL migration syntax, database constraints, function behavior and the RLS policies exercised by the assertions. It does not reproduce Supabase's full production role grants, JWT verification, PostgREST request lifecycle, Storage API upload/download behavior, concurrency/load characteristics or network controls. Live Supabase staging validation remains mandatory before production deployment.
