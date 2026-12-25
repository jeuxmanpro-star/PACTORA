# Authentication and workspace onboarding

## Implemented flow
- Supabase SSR client for Server Components, Server Actions and Route Handlers.
- Middleware refreshes the Supabase session for `/app/*` and `/auth/*`.
- Email/password sign-up and sign-in actions validate inputs on the server.
- Email confirmation callback exchanges the one-time code for a session.
- The protected `/app` route resolves the user with `auth.getUser()` and reads organizations through RLS.
- Organization creation calls the SECURITY DEFINER `create_organization` RPC, which atomically creates the organization, owner membership and initial audit event.
- Sign-out revokes the Supabase session and returns to the sign-in screen.
- Account recovery: `/auth/forgot-password` requests a reset link, the callback opens a recovery session and `/auth/update-password` sets the new password (see "Account recovery" below).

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
- Configure SMTP, rate limits and CAPTCHA/bot protection before public launch, and verify account recovery with a real mailbox.
- This code does not provision a Supabase project or apply database migrations automatically.
## Callback redirect boundary
The confirmation callback accepts only root-relative `next` paths. Protocol-relative paths, backslashes and ASCII control characters are rejected before URL resolution; invalid destinations fall back to `/app`. This prevents tab, CR or LF normalization from turning a seemingly local path into an external redirect. Query strings and fragments on valid local paths are retained. This check does not validate the deployment's incoming Host/proxy headers; the deployment must accept requests only for trusted hosts. Callback tests mock the Supabase code exchange and do not replace a real email-confirmation test.

## Account recovery
- `/auth/forgot-password` always answers with the same neutral confirmation, whether or not an account exists and even when the provider throttles the request, so it cannot be used to enumerate accounts. Only a missing configuration or a network failure is reported.
- The reset e-mail links to `/auth/callback?next=/auth/update-password`. The callback accepts either the PKCE `code` (the link must then be opened in the browser that requested it) or a `token_hash` with `type=recovery`, which also works on another device. To use the second form, set the Supabase "Reset password" e-mail template link to `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=recovery`.
- A `type=recovery` link can only lead to `/auth/update-password`; `next` is ignored. An invalid or expired link returns to `/auth/forgot-password?error=link`.
- `/auth/update-password` renders the form only when `auth.getUser()` confirms a session, and the action re-checks it. The identity is never read from the form. After a successful change, every other session of the account is signed out (best effort) and the user lands on `/app` with a confirmation.
- A user who is already signed in can also open `/auth/update-password` to change their password without typing the current one. Enable "Secure password change" in Supabase Auth if a recent sign-in must be required.
- Not verified here: delivery of the real e-mail and the hosted Supabase redirect allow-list. Unit and browser tests mock or omit the provider. Supabase's own e-mail rate limits apply; no additional throttling or CAPTCHA is added by this code.
