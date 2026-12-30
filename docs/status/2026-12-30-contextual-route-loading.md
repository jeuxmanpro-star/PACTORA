# PACTORA — contextual route loading surfaces

Date: 30 December 2026

## Delivered on main

Added a shared server-rendered `WorkspaceRouteLoading` surface and route-specific fallbacks for:

- Organization calendar / agenda.
- PACTOR-AI assistant.
- Organization feedback and administrator inbox.
- Contract detail.
- Sales document detail (quote / invoice).

The fallback is shaped around the destination instead of reusing a generic dashboard skeleton: calendar grid, assistant conversation panels, feedback rows, or dossier summary and record panels. The existing PACTORA mark and workspace visual tokens are reused.

## Accessibility and responsive behavior

- Announces the loading state through a concise `role="status"` message and sets `aria-busy="true"`.
- Hides decorative skeleton blocks from assistive technology.
- Uses a mobile layout for the assistant, metric panels, calendar cells and inbox rows.
- Honors `prefers-reduced-motion` (these skeletons intentionally have no required animation).
- Provides forced-colors borders and neutral surfaces.
- Uses the existing workspace stylesheet already imported by `src/app/app/layout.tsx`; no new runtime dependency.

## Research applied

Next.js App Router documentation recommends meaningful route-segment `loading.tsx` fallbacks so users receive immediate feedback and navigation remains interruptible. The current implementation follows that convention and keeps the fallback lightweight and server-rendered:

- https://nextjs.org/docs/app/api-reference/file-conventions/loading
- https://nextjs.org/docs/15/app/getting-started/fetching-data

The shadcn/ui dashboard blocks were used only as a reference for clear dashboard composition; no third-party source was copied and no new dependency was added:

- https://ui.shadcn.com/blocks/dashboard

## Validation and limitations

- Added `workspace-route-loading.test.tsx` covering all four variants, accessible busy/status semantics, PACTORA identity and contextual copy.
- The test has been committed but has **not** been observed passing locally or in CI.
- At the recorded check, GitHub Actions returned no push workflow run for the exact HEAD `be3cbc50f923b1e5ee3b46494295df053b388b35`.
- Vercel's commit status was `failure` and pointed to its build-rate-limit / plan-upgrade page. No preview deployment was found for that commit.
- No production deployment, promotion, database change or domain purchase was performed.

This phase improves perceived navigation responsiveness; it does not prove faster database queries or a measured Core Web Vitals improvement. Those require a running preview and browser performance measurements.
