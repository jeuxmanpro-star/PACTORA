# PACTORA — PACTOR-AI response cancellation

Date: 30 December 2026

## Delivered on main

PACTOR-AI's chat workspace now gives the user an explicit **Arrêter** control while a response is being generated.

Behavior:
- The in-flight HTTP request is connected to an `AbortController`.
- The user can stop a slow response immediately instead of waiting for the 30-second request deadline.
- On intentional cancellation, the unfinished optimistic user turn is removed and the exact prompt is restored to the composer so it can be edited or retried.
- Timeout and intentional cancellation produce different, clear messages.
- The request timer is cleared when the request settles.
- Leaving the assistant route aborts its in-flight request to avoid unnecessary background work.
- The stop control has keyboard focus styling, dark-theme styling, and reduced-motion compatibility.

No server action is triggered by the model. This change only cancels the current read-only chat request; it does not create or mutate business records.

## Research

- Next.js route loading documentation explains streaming and keeping shared layouts interactive while a segment is pending: https://nextjs.org/docs/app/api-reference/file-conventions/loading
- OWASP AI Agent Security guidance requires the application runtime—not the model—to enforce action permissions, and recommends explicit approval previews and audit trails before high-impact operations: https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html
- OWASP Authorization Cheat Sheet recommends deny-by-default and checking permissions on every request: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html

## Validation

- Added unit coverage for distinguishing intentional cancellation, timeout, provider errors, and retry guidance.
- The test code is committed but has not yet been observed passing in CI.
- No inference server, model endpoint, API key, database, or production environment was changed.
- No deployment was manually started.
