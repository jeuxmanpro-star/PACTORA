# ADR 0004 — Document rendering engine strategy

- Status: Accepted for a staged evaluation
- Date: 2026-12-20

## Context

PACTORA already owns the commercial records, tenant isolation, payment ledger, native `.pact` document format, and a categorized presentation catalog. The presentation studio currently renders commercial documents in React and delegates PDF creation to the browser print dialog. Replacing those records or the native `.pact` format with an external editor would create unnecessary coupling.

The next capability gap is a reusable, server/client-safe document rendering pipeline: stable PDF output, reusable layouts, preview parity, and controlled template persistence.

## Candidates reviewed

### pdfme

- Repository: https://github.com/pdfme/pdfme
- Documentation: https://pdfme.com/
- License reported by its project: MIT.
- Relevant capabilities: JSON-based templates, TypeScript PDF generation, browser/Node generation, form/viewer components, and an embeddable visual designer.
- Fit: strong candidate for a rendering/export adapter because templates are data-driven and generation can be separated from the designer.
- Risks to validate before dependency adoption: exact package versions and peer dependencies for React 19 / Next.js 15, server runtime compatibility, font/image asset handling, pagination and table behavior, and whether designer UI can be isolated from PACTORA's own editor.

### ERPNext / Frappe

- Repository: https://github.com/frappe/erpnext
- License: GPL-3.0.
- Relevant capabilities: mature order-to-cash workflows, quotation conversion, sales orders, invoices, delivery notes, print formats, and receivables.
- Fit: functional reference for domain behavior and workflow completeness.
- Decision: do not copy or embed GPL application code into the proprietary PACTORA application without a separate licensing review. Use public documentation and behavioral concepts as product research.

### react-print-pdf

- Repository: https://github.com/OnedocLabs/react-print-pdf
- Relevant capabilities: reusable React document components and PDF-oriented layouts.
- Fit: secondary candidate for component-level comparison; do not adopt until license, maintenance, pagination, and Next.js compatibility are checked against the current release.

## Decision

Keep PACTORA's commercial database, authorization, amount calculations, audit history, and `.pact` format authoritative.

Evaluate pdfme as an optional document-rendering adapter, not as a replacement for the commercial domain or the native document editor. The first integration slice must be isolated behind an adapter and must render from a validated, read-only presentation model. It must not write document totals, statuses, payments, or source records.

Do not add a runtime dependency until a minimal compatibility spike confirms:
1. React 19 and Next.js 15 compatibility in the current application.
2. Browser preview and generated PDF parity.
3. Correct French text, Unicode, embedded fonts, logos, and long descriptions.
4. Page breaks and multi-page line-item tables.
5. A4 and Letter layouts without changing commercial calculations.
6. Bundle size and server/client boundaries.
7. License notices for the exact packages and transitive assets shipped.

## Integration sequence

1. Define a PACTORA-owned, versioned presentation DTO from existing commercial records.
2. Build a read-only adapter from that DTO to a pdfme template and input data.
3. Compare output against the existing React/browser-print presentation.
4. Add template persistence per organization only after template ownership, permissions, and versioning are defined.
5. Keep the existing renderer as fallback until parity and regression coverage are demonstrated.

## Non-goals

- Replacing Supabase commercial tables or database-side monetary invariants.
- Importing ERPNext's GPL code into PACTORA.
- Treating a generated PDF or printed receipt as an electronic signature or legally probative archive.
- Claiming direct thermal-printer hardware support from ordinary browser PDF printing.

## Release gates

No production rollout until the adapter passes rendering, tenant-boundary, authorization, and document-integrity checks. No production deployment is authorized by this decision.
