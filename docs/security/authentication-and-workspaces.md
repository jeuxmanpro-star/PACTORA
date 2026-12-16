# Authentication and workspace onboarding

## Implemented flow
- Supabase SSR client for Server Components, Server Actions and Route Handlers.
- Middleware refreshes the Supabase session for `/app/*` and `/auth/*`.
- Email/password sign-up and sign-in actions validate inputs on the server.
- Email confirmation callback exchanges the one-time code for a session.
- The protected `/app` route resolves the user with `auth.getUser()` and reads organizations through RLS.
- Organization creation calls the SECURITY DEFINER `create_organization` RPC, which atomically creates the organization, owner membership and initial audit event.
- Sign-out revokes the Supabase session and returns to the sign-in screen.

## Required Supabase configuration
Set the following deployment environment variables:
- `NEXT_PUBLIC_SUPABASE_URL`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY`
- `NEXT_PUBLIC_APP_URL` (the canonical HTTPS application URL in production)

In Supabase Auth, configure the Site URL and allow-list the exact callback URL:
`https://YOUR_APP_HOST/auth/callback`

Email confirmation should remain enabled for production. Configure SMTP and email templates before inviting real users.

## Security boundaries
- The browser receives only the Supabase anon/publishable key.
- The service-role key is not used by these routes and must never be exposed as a public environment variable.
- Server-side identity is verified with `auth.getUser()`, not trusted from client-submitted identity fields.
- Workspace reads are governed by organization RLS policies.
- Workspace creation is a single database transaction inside the RPC; the caller becomes the initial active owner.
- Auth actions intentionally return generic credential errors to avoid account enumeration.

## Deployment and verification gates
- Apply migrations in chronological order to a disposable Supabase project first.
- Verify email confirmation, callback URL, cookie refresh, logout and expired-session behavior.
- Run two-user and cross-tenant RLS tests before production.
- Configure SMTP, rate limits, CAPTCHA/bot protection and account recovery before public launch.
- This code does not provision a Supabase project or apply database migrations automatically.
## Callback redirect boundary
The confirmation callback accepts only root-relative `next` paths. Protocol-relative paths, backslashes and ASCII control characters are rejected before URL resolution; invalid destinations fall back to `/app`. This prevents tab, CR or LF normalization from turning a seemingly local path into an external redirect. Query strings and fragments on valid local paths are retained. This check does not validate the deployment's incoming Host/proxy headers; the deployment must accept requests only for trusted hosts. Callback tests mock the Supabase code exchange and do not replace a real email-confirmation test.
