# Dashboard performance: stream PACTORA Pulse independently

## Problem
The organization dashboard wrapped PACTORA Pulse in a React Suspense boundary and displayed a skeleton, but the page awaited four Pulse source queries before returning its JSX. The boundary could not stream the rest of the dashboard while those reads were pending.

## Change
- Kept the small active-cash-account query in the dashboard because onboarding uses it to detect whether an organization has a cash account.
- Moved balances, open invoices, and CRM opportunity reads into the async `WorkspacePulseSection`, inside the existing Suspense boundary.
- Kept payment, credit-note, refund, contract-obligation, and contract reads in that section.
- Preserved tenant filters, bounded result limits, overflow detection, and the rule that no incomplete financial score is displayed.
- Kept the existing loading skeleton so the dashboard can render its other sections while Pulse metrics load.

## Research
This follows current Next.js App Router guidance: slow data reads block their parent; move each read into the component that needs it and wrap that async component in Suspense to stream the rest of the route.
- https://nextjs.org/docs/app/getting-started/fetching-data
- https://nextjs.org/learn/dashboard-app/streaming
- https://react.dev/reference/react/Suspense

## Validation
Committed to `main`. GitHub Actions run 52748824928 was pending at the time of implementation. Vercel has separately reported a build-rate-limit failure on recent commits. No production deployment was initiated. Runtime performance improvement still needs measurement on a functioning preview with representative organization data.
