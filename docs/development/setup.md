# Local development setup

## Requirements
- Node.js 24 LTS (required by the repository's `engines.node` and ZXing dependency)
- npm 10 or newer
- Docker for the local Supabase stack
- A Supabase project for hosted authentication, PostgreSQL and private Storage (local Supabase is preferred for development)

## Start the application
1. Clone `https://github.com/jeuxmanpro-star/PACTORA.git` and work from `main`.
2. Install dependencies with `npm install --legacy-peer-deps`.
3. Copy `.env.example` to `.env.local`.
4. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_APP_URL`.
5. Start the application with `npm run dev`.

The application is available at `http://localhost:3000`.

## Local Supabase
The repository contains `supabase/config.toml`. Start a disposable local stack with:

```bash
npx supabase start
```

The local database test script resets the local database and reapplies all files in `supabase/migrations` in filename order:

```bash
npm run test:supabase:local
```

Do not point this reset command at a shared or production database.

## Supabase Auth configuration
- Configure the Supabase Auth Site URL to the local application URL.
- Add `http://localhost:3000/auth/callback` to the Auth redirect allow-list.
- Keep email confirmation enabled and configure SMTP for production.
- The service-role key is server-only. Never expose it in a `NEXT_PUBLIC_*` variable.

## Database and Storage migrations
- Review the complete ordered migration history under `supabase/migrations/`; do not apply only the original foundation migrations.
- For a fresh disposable local database, use `npx supabase db reset` (or `npm run test:supabase:local`, which performs the reset and smoke test).
- Review migration diffs and take a verified backup before any shared or production migration.
- Verify Storage policies, the RLS matrix and RPC behavior with at least two test users and two organizations.

The PostgreSQL integration suite is available through `npm run test:db`. It expects a disposable PostgreSQL instance and applies the repository migrations before running assertions and concurrency checks.

## Quality checks
- `node scripts/check-migrations.mjs`
- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run test:db`
- `npm run test:supabase:local`
- `npm run test:browser`
- `npm run build`

For browser tests, install Chromium with `npx playwright install --with-deps chromium`. The browser suite uses its configured local test server; private Supabase journeys still require an isolated test environment.

## Offline sales drafts
The sales-document form supports local encrypted drafts, idle autosave, manual save, restore, delete and explicit cloud-copy synchronization. The local SQLite database is scoped by user and organization; draft payloads are encrypted with a browser-kept non-exportable AES-GCM key. If browser site data or the keyring is deleted, local encrypted drafts may become unrecoverable. Cloud copies are separate and can be restored after authentication.

This is not yet a full offline workspace: private application routes and API responses are intentionally excluded from Service Worker caching. The PowerSync client is used for local-only SQLite storage; a PowerSync Service / Sync Streams deployment is not configured.

## Production environment variables

Before a production release, configure the environment in Vercel and run `npm run supabase:preflight`:

- Public client settings: `NEXT_PUBLIC_APP_URL`, `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`.
- Server-side Supabase operations: `SUPABASE_SERVICE_ROLE_KEY` (server-only; never prefix it with `NEXT_PUBLIC_`).
- Scheduled jobs: `CRON_SECRET` (at least 32 random characters).
- Encrypted webhook delivery: `WEBHOOK_ENCRYPTION_KEY` (32 random bytes encoded in Base64).
- If PI-SPI is enabled: `PI_SPI_CREDENTIALS_ENCRYPTION_KEY` (32 random bytes encoded in Base64) and `PI_SPI_RPC_SERVER_PROOF` (32 random bytes encoded as unpadded Base64URL). See [the PI-SPI integration setup](../integrations/pi-spi.md) for exact generation and access requirements.

Generate independent keys for each purpose. Never reuse the same value across secrets, commit them, or paste them into source code. The preflight reports missing optional service integrations as warnings and rejects malformed keys without printing secret values.

## Secrets and data
Do not commit `.env.local`, API keys, service-role credentials, real customer documents or production data. Use synthetic data for development and tests.

## Production caveats
A green CI run is necessary but not sufficient for launch. Production readiness still requires an isolated staging deployment, backup-and-restore rehearsal, monitoring and alerting, account recovery and abuse controls, cross-browser/mobile accessibility review, and jurisdiction-specific legal/tax review of accounting and signature flows.
