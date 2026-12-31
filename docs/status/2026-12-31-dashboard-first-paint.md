# Dashboard first-paint and deferred Pulse reads

Date: 31 December 2026  
Branch: `main`

## Problem

The dashboard already streamed the detailed financial Pulse behind React Suspense, but it still loaded the full active cash-account set in the parent route. That query existed only to answer one onboarding question: whether an active account existed in the organisation's reporting currency. It therefore delayed the dashboard's first response with data needed only by the Pulse section.

## Change

- Replaced the parent route's up-to-1,001 account read with a tenant-scoped existence probe selecting only `id`, matching the organisation currency, and returning at most one row.
- Moved the full active cash-account read into `WorkspacePulseSection`, behind the existing Suspense boundary.
- Kept the account read tenant-scoped and bounded at 1,001 rows; the sentinel is excluded from Pulse calculations, and an overflow still suppresses the score.
- Preserved the existing Pulse calculation, financial ledger caps, and "no incomplete score" behavior.
- Added regression tests for the parent-route query contract and the deferred account query.

## Why this architecture

Next.js recommends moving slow data reads into the component that needs them and wrapping that async component in Suspense, so unrelated page sections can render while the slower section streams in:
- https://nextjs.org/docs/app/getting-started/fetching-data
- https://nextjs.org/learn/dashboard-app/streaming

The parent still waits for the small contact/document previews and one-row onboarding check. This change does not claim a measured Core Web Vitals improvement; that requires a functioning preview and representative production-like data.

## Validation

- Regression tests added/updated for dashboard and Pulse query placement, tenant filters, and sentinel handling.
- GitHub Actions and Vercel must be checked against the resulting `main` SHA before this phase is considered fully validated.
