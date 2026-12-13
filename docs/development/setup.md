# Local development setup

## Requirements

- Node.js 22 LTS
- npm 10 or newer
- A Supabase project for authentication and PostgreSQL-backed features

## Start the application

1. Clone the repository.
2. Install dependencies with `npm install`.
3. Copy `.env.example` to `.env.local`.
4. Add the public Supabase project URL and anonymous key when a Supabase project is ready. Never place a service-role key in a `NEXT_PUBLIC_*` variable.
5. Start the application with `npm run dev`.

The application is available at `http://localhost:3000`.

## Quality checks

- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run build`

## Database foundation

The initial migration is in `supabase/migrations/`. It targets a fresh Supabase project and creates:

- User profiles linked to Supabase Auth
- Organizations
- Organization memberships and roles
- An append-only audit-log table
- Server-side membership helpers and an atomic organization-creation function
- Initial row-level security policies

Review migrations before applying them to any shared or production database. Do not run the initial migration against a database that already contains conflicting objects. Cross-tenant negative tests and a full policy review are required before production use.

## Secrets and data

Do not commit `.env.local`, API keys, service-role credentials, real customer documents or production data. Use synthetic data for development and tests.
