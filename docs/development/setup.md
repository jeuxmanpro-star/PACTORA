# Local development setup

## Requirements
- Node.js 22 LTS
- npm 10 or newer
- A Supabase project for authentication, PostgreSQL and private Storage

## Start the application
1. Clone the repository and create a dedicated branch from an up-to-date `main` (see `AGENTS.md`; do not commit directly to `main`).
2. Install dependencies with `npm install --legacy-peer-deps`.
3. Copy `.env.example` to `.env.local`.
4. Set `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` and `NEXT_PUBLIC_APP_URL`.
5. Start the application with `npm run dev`.

The application is available at `http://localhost:3000`.

## Supabase Auth configuration
- Configure the Supabase Auth Site URL to the local application URL.
- Add `http://localhost:3000/auth/callback` to the Auth redirect allow-list.
- Keep email confirmation enabled and configure SMTP for production.
- The service-role key is not used by the application flows. Never expose it in a `NEXT_PUBLIC_*` variable.

## Database and Storage migrations
Review and apply every file in `supabase/migrations/` to a fresh, isolated Supabase project in strict filename (14-digit timestamp) order. The schema spans many ordered migrations (175+), not only the initial three foundation files. For integration testing, `npm run test:db` applies the complete ordered set against a disposable PostgreSQL instance after `scripts/db-integration/bootstrap.sql`.

These migrations have not been applied to a live project by the repository files themselves. Do not run them against a shared or production database without a reviewed backup and migration plan. Verify the Storage policies, RLS matrix and RPC behavior with at least two test users and two organizations.

## Quality checks
- `node scripts/check-migrations.mjs`
- `npm run typecheck`
- `npm run lint`
- `npm test`
- `npm run test:db` (against a disposable PostgreSQL instance with `PGHOST`/`PGPORT`/`PGUSER`/`PGPASSWORD`/`PGDATABASE`)
- `npm run build`

## Secrets and data
Do not commit `.env.local`, API keys, service-role credentials, real customer documents or production data. Use synthetic data for development and tests.

## Current functional coverage
- Sign up, confirm email, sign in and sign out.
- Create an organization and enter its protected workspace.
- Create customer/supplier contacts.
- Create a multi-line quote or invoice draft; database triggers calculate line and header totals.
- Issue a draft document, record invoice payments and review the payment ledger.
- Upload a private file, inspect immutable versions and download through a short-lived signed URL.
- Print a sales document or save it as PDF from the browser print dialog.

PDF print output is a convenience layout, not a statement of tax or legal compliance. Production use requires jurisdiction-specific review, malware scanning, backups and operational monitoring.
## Tests navigateur publics

Après installation des dépendances, exécuter `npx playwright install --with-deps chromium` puis `npm run test:browser`. Le serveur de test utilise le port local 3100 et démarre sans configuration Supabase pour éviter toute interaction avec des données réelles. Les tests couvrent les écrans publics d'authentification ; une validation Supabase complète et les parcours privés nécessitent un environnement de test isolé distinct. `CHROMIUM_PATH` permet, si nécessaire, d'utiliser un exécutable Chromium préinstallé.
