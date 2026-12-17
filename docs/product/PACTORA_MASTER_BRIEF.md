# PACTORA — Master Product Brief

**Tagline:** ONE PLATFORM. EVERY OPERATION.

## 1. Product thesis
PACTORA is a modular, multi-tenant SaaS for professional and personal operations. It connects documents, commercial workflows, agreements, signatures, payments, verification and automation in one auditable workspace. It must become a serious, monetizable, production-grade product—not a static prototype, a basic CRUD dashboard or a generic AI wrapper.

**Initial market context:** Burkina Faso and West Africa, with an architecture that can expand internationally. Support local realities without hard-coding the product to one country: currencies, languages, tax settings, document formats, payment providers and jurisdiction-specific rules must be configurable.

**Users:** merchants, SMEs, entrepreneurs, independent professionals, organizations, teams, employees and individuals. Provide personal and organization workspaces, role-based access and workflows that remain approachable for non-technical users.

## 2. Product modules — target scope

### 2.1 Identity, workspaces and governance
Authentication, account recovery, profiles, preferences, personal workspaces, organizations, invitations, memberships, roles, permissions, organization switching, business identity, legal details, tax identifiers, country, currency, language and audit trail.

### 2.2 CRM and relationship book
Customers, prospects, suppliers, partners and contacts; contact details, tax identifiers, addresses, notes, history, search, filters, non-destructive archiving and links to quotes, invoices, payments and documents.

### 2.3 Document workspace and generation
Create, edit, organize, version, preview, print, export, download and share documents securely. Provide reusable templates and organization branding. PDF is a priority; support other formats when justified. Documents include invoices, quotes, receipts, purchase orders, contracts, certificates, letters, reports and custom documents. Preserve private storage, access control, metadata, versions and integrity.

### 2.4 Commercial workflows and invoicing
Quotes, quote-to-invoice conversion, invoices, credit notes, receipts, deposits, installments, due dates, taxes, discounts, numbering, multi-currency and regional settings. Financial states must be derived from real operations, not arbitrary client edits. Support partial/multiple payments, refunds, credits, balances and reconciliation. Preserve immutable audit history.

### 2.5 Payments and treasury
Record and track payments, configurable payment methods, provider integrations, reconciliation and refunds. Isolate providers behind interfaces. Implement idempotency, concurrency control, signed webhooks and error handling. Never simulate a real transfer or claim confirmation without provider evidence.

### 2.6 Pactora Sign
Signature requests, signers, invitations, explicit consent, refusal, expiry and status tracking. Provide a drawing studio (mouse, touch, stylus), image import and background cleanup, private per-organization asset library, multipage PDF placement, positioning, resizing, orientation, preview and final export. Preserve immutable source versions, server-computed SHA-256, timestamps and append-only events. Build a verifiable evidence dossier containing source/version/hash, declared signer identity, consent, event chronology and outcome. A signature image is not identity proof and does not automatically establish legal validity; use jurisdiction-aware trust levels and integrations.

### 2.7 Stamps, seals and document identity
Create, import and edit visual stamps/seals with text, shapes, colors, logos and templates; export transparent assets and place them in documents. Clearly distinguish graphic appearance from institutional authentication or legal evidentiary status.

### 2.8 Contracts, obligations and case files
Contracts, parties, clauses, obligations, deadlines, renewals, attachments, status, reminders, change history and links to signatures and invoices. Provide structured case files and secure sharing.

### 2.9 Verification and institutional services
Verification portal/service for documents, signatures, references and evidence. Use secure verification IDs/codes, minimal public disclosure, expiry/revocation and anti-enumeration controls. Never expose private documents or personal data. Do not claim partnerships, accreditations or official recognition that do not exist.

### 2.10 Automation, AI and productivity
Workflow templates, rules, reminders, tasks, notifications and repetitive actions. AI can assist with drafting, extraction, classification, summarization, invoice preparation and analysis. Log AI-assisted actions, apply least privilege and defend against prompt injection in uploaded documents or external content. Human confirmation is mandatory before actions that pay, sign, delete, publish or expose sensitive information.

### 2.11 Differentiating extensions
Explore useful, monetizable capabilities such as an intelligent document vault, secure share links, PACTORA Link Preview System, official brand identity assets, customer/supplier portal, document collection, forms, smart reminders, analytics, verification center, APIs, webhooks, integrations and sector-specific workflows. Prefer solving real user problems over adding novelty for its own sake.

### 2.12 SaaS operations and monetization
Plans, subscriptions, quotas, organization entitlements, trials, platform billing, support/admin console, strict privilege separation, audit and privacy-aware usage analytics. Design for multi-country and multi-currency operation.

## 3. Brand and visual direction

### Core aesthetic
A premium, polished, modern SaaS with a **liquid-glass** visual language. References:
- https://github.com/bilalgursen/liquid-glass
- https://liquidglass.onemorethink.dev/docs

Use these as inspiration, not as a mandate to copy a demo. The result must work as a serious business application.

### Palette
- Inspect the actual Pactora logo and existing brand assets first; derive and document exact brand colors from those assets.
- Light mode: clean white/off-white, subtle neutral surfaces, strong readable dark text.
- Dark mode: deep black/charcoal foundations with carefully separated surfaces.
- Use logo-derived brand colors as controlled accents in charts, curves, status indicators, focus states, selected controls and identity details—not as the dominant page background.
- Avoid bright cyan and generic blue-violet AI styling. Do not make the whole product purple. Do not invent exact brand hex values without examining the logo.
- If no usable logo asset exists, state that limitation and propose a clearly provisional palette.

### Liquid-glass implementation
Subtle translucency, backdrop blur, restrained reflections, fine borders, layered depth and coherent shadows. Use glass where it improves hierarchy (navigation, overlays, panels, contextual controls), not everywhere. Keep text, tables and forms readable. Provide fallbacks for browsers/devices with limited backdrop-filter support.

### Product UI quality
Intentional typography, strong hierarchy, generous but efficient spacing, consistent grids, coherent icons, restrained motion and useful micro-interactions. Fully design tables, forms, dashboards, navigation, dialogs, toasts, empty/loading/error/success states. Support desktop, tablet and mobile. Keyboard navigation, visible focus, sufficient contrast, reduced-motion support and touch target sizing are required. Avoid excessive cards, gratuitous gradients, distracting animation and generic AI dashboard tropes.

## 4. Architecture and engineering invariants
- Tenant isolation and authorization are enforced server-side; client-supplied organization IDs are not authorization.
- RLS policies are restrictive and tested; private files stay private.
- Every sensitive mutation is attributable and auditable.
- Financial and signature states are explicit, validated transitions.
- External integrations are isolated behind provider interfaces.
- Secrets, service-role credentials, raw tokens, private documents and personal data never enter source control or public responses.
- Hashes used as evidence are computed from bytes fetched from trusted storage on the server.
- Public verification endpoints expose only minimum necessary metadata and resist enumeration.
- AI-generated actions are explainable and human-confirmed for high-impact operations.

## 5. Known work to verify before changing
Prior project work has included CRM contact editing/archive with audit events; financial invoice status reconciliation after credits/refunds/payments; Pactora Sign request/signer/event foundation; immutable document versions and SHA-256; hashed invitation tokens; atomic RPCs and restrictive RLS; public invitation metadata with private document resolution reserved to service role; drawing studio; local signature-image cleanup/import; private organization signature asset library; and Link Preview with server OG/Twitter metadata, organization-isolated cache, quotas and SSRF-protected image proxy.

Previously reported PRs included #10, #12, #14, #23, #25 and #26. These references may be stale. Inspect current GitHub state, branch bases, commits and CI before relying on them. Some PDF placement work may exist in older branches; audit compatibility rather than copying blindly.

## 6. Working method
1. Read repository instructions, architecture docs, code, migrations, tests, workflows and recent history.
2. Inspect open PRs and branch dependencies. Identify implemented-but-unmerged work.
3. Maintain a verified feature inventory: shipped, partial, missing, blocked and risky.
4. Prioritize security, data integrity and complete user journeys.
5. Implement substantial vertical slices with tests and documentation.
6. Keep changes reviewable; split very large work into coherent PRs.
7. Report exact tests run, actual outcomes, remaining risks and next step. Never invent a global completion percentage.

## 7. Git and release policy
Never commit or push directly to `main`. Use dedicated feature branches and draft PRs against the correct dependency branch. Never merge, deploy production, alter production secrets/domains or operate real payments/data without explicit authorization. Do not rewrite shared history or close existing PRs without a documented reason. Keep migrations additive and safe, follow naming conventions and test rollback/compatibility where appropriate.

## 8. Definition of done
A feature is done only when its real user journey works, authorization and tenant isolation are tested, error/loading/empty states are handled, responsive/accessibility behavior is acceptable, relevant CI checks pass, documentation is updated and limitations are stated. A design-only screen or untested scaffold is not a completed feature.
