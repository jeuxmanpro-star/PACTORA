# Open-source integration research

Research snapshot: 2026-12-20

This register separates code that is already integrated from candidates that still need compatibility, security, test, and license review. A public repository being open source does not automatically make its full application a safe drop-in for PACTORA.

## Integrated in this iteration

| Project | License / stack | PACTORA decision |
| --- | --- | --- |
| [ClawPDF](https://github.com/shanto12/clawpdf) | MIT; Next.js 15, React 19, PDF.js, pdf-lib, Tesseract.js | Used as an implementation reference for browser OCR. PACTORA has its own multi-page OCR workflow with French and English recognition, local PDF rendering, progress reporting, and TXT export. No ClawPDF application source files were copied. |

## Strong candidates for selective adaptation

| Project | Verified license / stack | Useful capabilities | Compatibility and decision |
| --- | --- | --- | --- |
| [Lumio](https://github.com/vipinyadav01/lumio-design-studio) | MIT; Next.js 16, React 19.3, Fabric.js 7, PostgreSQL, Bun | Multi-page design canvas, layers, grouping, alignment, effects, 100-step undo/redo, editable SVG import, bulk CSV-to-graphics, .lumio project packages, PNG/JPG/SVG/PDF export | Best current candidate for the next graphic-studio research pass. Its Next/React versions are ahead of PACTORA and its repository is young; port isolated canvas features, not its auth/database stack. |
| [OpenDesign](https://github.com/clawnify/OpenDesign) | MIT; Preact, Fabric.js 6, Hono, SQLite/Cloudflare D1 | Social graphic templates, Fabric canvas and design-oriented UI | Good source for canvas interactions and visual patterns. Preact and its server/database stack mean it is not a direct PACTORA dependency. |
| [Marketifyall Design Editor](https://github.com/Aadilhassan/Marketifyall-design-Editor) | MIT; React 17, Fabric.js 4, Scenify SDK, Redux, Base Web | Canva-style templates, Brand Kit, image effects, background removal, multi-track video timeline, animation presets, MP4/WebM/GIF export | Rich feature reference, but old React/Fabric and a large dependency tree make wholesale integration unsafe. Selective port only after dependency and security review. |
| [RK Word Editor](https://github.com/raazkhnl/rk-word-editor) | MIT; framework-agnostic TypeScript, Tiptap/ProseMirror, docx | Word-style editor, DOCX import/export, page layout, tables, images, track changes, find/replace, text boxes, print/PDF, headless core and UI package | Strong candidate to accelerate PACTORA's long-form document editor. Small/new project; independently review import/export correctness, accessibility, XSS boundaries, tests, and package provenance before production adoption. |
| [React Flow](https://github.com/xyflow/xyflow) | MIT; React | Visual node editor and workflow canvas | Already present in PACTORA as @xyflow/react; extend the existing integration rather than adding another workflow canvas. |
| [Vortex](https://vortex.omni.dev/) | Apache-2.0 according to project site | Workflow runtime, visual builder, retries, schedules, observability, 500+ integrations | Candidate for a future automation-engine comparison. Runtime, license file, tenancy model, and execution security still need repository-level review. |


| [CasualOffice Docs / Casual Editor](https://github.com/CasualOffice/docs) | Apache-2.0 outer application; embedded `docx-editor/` subtree retains MIT from EigenPal; React 19 peer support | Paginated Word-like editor, DOCX import/export, tables, headers/footers, comments, tracked changes, OOXML rendering, spellcheck, version history and optional Yjs collaboration | Strong full-editor candidate. The editor is technically separable through `DocxEditor` / `CasualEditor` and a host-provided file source. However, its React package brings a broad dependency set including local ML/LLM libraries and many ProseMirror peers. PACTORA has not embedded the full editor; see the new DOCX export path below. |
| [Canvix](https://github.com/mir-ashiq/canvix) | MIT; Next.js 16, React 19, Konva, Prisma/PostgreSQL | 366 templates, canvas editing, filters, background removal, AI features using customer keys, PNG/JPG/WebP/SVG/PDF/PPTX/video/GIF export | Excellent feature reference and permissive license. Its Next.js 16, Prisma, Cloudflare, and database architecture is not a drop-in for PACTORA's Next.js 15 / Supabase stack. Port selected canvas components after auditing the full dependency tree. |
| [Doory](https://github.com/shaongitbd/doory) | Attribution Assurance License (custom, not standard MIT/BSD) | Curved text, layers, animation, transitions, audio, brand kits, real-time collaboration, PNG/JPG/SVG/PDF/MP4/WebM/GIF export | Feature-rich research target, but the custom license requires prominent attribution and has binary redistribution obligations. Do not copy code until legal review and attribution requirements are accepted. |
| [HyCanvas](https://github.com/hyscaler/HyCanvas) | AGPL-3.0 | Unified design editor for graphics, slides, video, whiteboards, documents and sheets; exports including PPTX and GIF | Potentially broad feature source, but AGPL obligations can affect a proprietary hosted SaaS. Keep as architecture reference unless the product's licensing strategy explicitly accepts AGPL. |
| [Plakat](https://github.com/rajishere9/plakat) | MIT; React, Konva, Zustand, PostgreSQL; Node >=22 | Template-driven multi-page design editor, layers, crop and image filters, brand kits, portable JSON projects, pixel-matched PNG/JPG/PDF rendering | Strong renderer/schema reference. Current Node >=22 requirement is above PACTORA's Node >=20.11 baseline; project is early and has no user-account layer. Selectively port only after compatibility/security review. |
| [CasualOffice Sheets](https://github.com/CasualOffice/sheets) | Apache-2.0 application; verify each workspace package and dependency separately | Self-hosted spreadsheet with XLSX round-trip, formulas and real-time co-editing | Useful spreadsheet architecture reference; inspect package boundaries and licensing before selecting any module. |

## DOCX generation now integrated

- Added `docx` (dolanmiu/docx), version range `^9.18.0`, under MIT. The library generates Office Open XML files from structured content; it is not a fidelity-preserving Word import/editing engine.
- Added `src/lib/pact-docx-export.ts` and tests. Native PACT exports retain text styling, tables, PNG/JPEG images and page sequence in a reflowable DOCX.
- Added an organization-scoped API route at `/api/organizations/[organizationId]/documents/pact/[documentId]/docx`, which checks active membership and reads the latest private native package.
- Exposed the Word export link from the private document studio.
- Important conversion boundary: Word paragraphs reflow content; absolute canvas coordinates, decorative vector shapes, and exact PACT page composition are not preserved. Referenced WebP assets are rejected with an actionable message rather than silently dropped.
- Upstream implementation reference: [docx](https://github.com/dolanmiu/docx), MIT. Quickstart confirms Node support and text, table and image generation: https://github.com/dolanmiu/docx/blob/master/docs/quickstart.md.

## Useful, but not a direct free/commercial fit

- [BlockNote](https://www.blocknotejs.org/): its core editor is open source and available for commercial use, but its XL export and advanced packages (including DOCX/PDF export) require a subscription for closed-source products. Do not treat the entire feature set as a free MIT drop-in.
- [Univer](https://univer.ai/compare/): Apache-2.0 core is attractive for spreadsheet/document foundations, but some editors and advanced modules are commercial. Review each package separately.
- [ONLYOFFICE Docs](https://github.com/ONLYOFFICE): a full office suite, but the Community Edition is AGPL-3.0. This is a legal/architecture decision, not a dependency to add casually to a closed-source SaaS.

## Integration rules

1. Prefer importing a focused library or porting a bounded component over embedding an entire unrelated application.
2. Verify the exact repository license and all transitive dependency licenses; preserve required copyright and license notices.
3. Check React, Next.js, Node, TypeScript, bundler, and CSS compatibility against PACTORA before adding packages.
4. Do not connect third-party demo backends, analytics, storage, or authentication to tenant data.
5. Keep tenant authorization and storage in PACTORA. Imported UI code must call PACTORA's authenticated APIs and must never bypass organization membership or role checks.
6. Review untrusted HTML/SVG, image URLs, file parsing, workers, uploads, and export paths for XSS, SSRF, decompression/resource exhaustion, and data leakage.
7. Record what was copied, what was independently implemented, the upstream commit/version, and the applicable notices.

## Current status

- Browser OCR and the PDF tools hub have been committed to main; the latest GitHub Actions run is pending/in progress at the time of this snapshot.
- The graphic editor and Word editor projects above are research candidates, not yet integrated.
- No overall PACTORA completion percentage is asserted here: the product scope spans multiple large modules and requires a verified feature-by-feature audit.


## New repository audit — December 2026

### Integrated: React image editor

- [Ascentspark React Image Editor](https://github.com/ascentspark/react-image-editor) — package `@ascentsparksoftware/react-image-editor@1.3.0`, MIT, React 19 peer dependency, Fabric.js 7 engine. Its public component supports crop, rotate, filters, drawing, text, shapes, redaction, layers, grouping, alignment, guides, undo/redo, and PNG/JPEG/WebP/SVG/PDF/JSON export. It also exposes a headless `EditorEngine` API.
- PACTORA has an organization-scoped **Atelier image** at `/app/[organizationId]/image-studio`. The current implementation now mounts the upstream `ImageEditor` in `full` mode (client-only dynamic import), with crop, rotate, straighten, flip, resize, drawing, text, shapes, arrows, redaction, filters, layers, grouping, alignment, undo/redo, and PNG/JPEG/WebP/SVG/PDF export. It accepts PNG/JPEG/WebP files up to 25 MiB, keeps source images in browser object URLs, and downloads the returned `Blob` through PACTORA's host callback. No image upload or server persistence is performed by this studio. AI background removal and HEIC import remain disabled because their optional model/decoder dependencies are not installed.
- Compatibility rationale: React 19 is already used by PACTORA. The editor is dynamically imported to keep its Fabric.js bundle out of the initial server-rendered bundle. Its global stylesheet is loaded from the root layout. Upstream MIT copyright is recorded in `docs/third-party-notices.md`.
- Upstream package metadata and API were inspected before integration: `packages/react-image-editor/package.json`, `src/index.ts`, and `src/ui/ImageEditor.tsx`. This is a direct component integration, not a rewrite of its engine.

### High-value candidates for the next integrations

- [openworld studio](https://github.com/jairemanuels/openworld-studio) — MIT, TypeScript + Konva, no framework lock-in. Its model/operations/history modules cover pages, layers, serialization, selection, snapping, multi-select, and undo/redo. The current editor includes templates, text/shapes/images, page management and PNG/PDF export. Strong candidate for selectively adapting its pure core modules to PACTORA's native `.pact` model; do not replace PACTORA's persistence or tenant authorization with its browser storage.
- [Folio](https://github.com/doktorigi/folio) — MIT, PDF.js + pdf-lib. Beyond page operations, its README describes existing-text editing, OCR, annotations, comments, undo/redo, signatures, and a redaction flow that removes covered content by rasterizing the affected page. Candidate for a carefully isolated PDF text-editing/redaction module; verify implementation details and PDF fidelity before integration.
- [CasualOffice Docs](https://github.com/CasualOffice/docs) — a substantial Word-like paginated DOCX editor with real-time collaboration. Important license boundary: the repository's editor subtree `docx-editor/` retains its upstream MIT license, while the surrounding repository is Apache-2.0 and its repository-level GitHub license metadata is not conclusive. Reuse only the editor subtree after checking its own LICENSE, package graph, and attribution. Collaboration additionally requires its Yjs/Hocuspocus server and a PACTORA tenant-aware persistence adapter.
- [Diwan](https://github.com/vul-os/diwan) — MIT OR Apache-2.0, complete documents/spreadsheets/slides/whiteboards suite with collaboration. It is a separate Go 1.25 server and React 18 application using peer-to-peer CRDT collaboration. It is not a drop-in React 19 component; consider only as a separately deployed service after a tenancy, identity, storage, and security integration design.
- [FormKitCN](https://github.com/Johuniq/formkitcn) — MIT visual form builder with 22 field types, conditional logic, multi-step forms, Zod validation, undo/redo and code/JSON export. It targets a newer Next.js/shadcn stack than PACTORA; inspect the builder's component boundaries before porting.
- [Canvix Design Studio](https://github.com/thejagrit-ai/canvix-design-studio) — feature-rich Konva/Next.js design platform with 63 fonts, curved text, animations, collaboration, version history, AI/MCP integrations and SVG/PNG/PDF/video export. The repository API did not return a recognized SPDX license and the tree audit did not surface a root LICENSE file; **do not copy or ship its code until its actual license is located and verified**.

### Integration delivered in this pass

- Added the MIT React image editor dependency and global stylesheet.
- Added the organization-scoped image-studio route, authenticated through the existing organization membership check.
- Added an Atelier image navigation entry.
- Added upstream attribution to the third-party notices.
- The editor's optional AI model, cloud features, and upstream demo services are not connected to PACTORA.

### Verification status

- GitHub Actions runs for the latest image-studio commits were queued at the time of this update. A queued or cancelled run is not a passing build. Do not report this integration as CI-verified until a run on the latest main SHA completes successfully.
- A product-wide completion percentage remains unverified. A growing set of integrated modules does not establish that the full Word/Photoshop/Illustrator/PDF/automation/dashboard scope is complete; use a feature-by-feature acceptance audit before assigning a percentage.

## Further open-source audit — 20 December 2026

### Word editor selected for integration

- [Extend React DOCX](https://github.com/extend-hq/react-docx) — package `@extend-ai/react-docx@0.15.5`, MIT, React 18+ peer support. Its React editor includes paginated DOCX import/edit/export, page layout, tables, images, form fields, comments, tracked changes, undo/redo and lower-level OOXML/model APIs. The project has a dedicated unit, Word-differential and visual-test toolchain; its parser and serializer use a lazily loaded Rust/WASM runtime and a same-origin import worker.
- PACTORA's `feat/docx-word-studio` branch adds an organization-protected Word Studio, DOCX import (25 MiB cap), image insertion (PNG/JPEG/WebP, 10 MiB cap), common formatting/list/table controls, tracked-change/comment visibility, and DOCX export. The UI is browser-local: it downloads the edited DOCX and does not silently upload or overwrite a private vault file. Re-import the result into the private vault to store it.
- Integration is pending PACTORA CI and Next.js production-build verification. The upstream monorepo's development toolchain declares Node 22.23.4+, while its published React package has no consumer `engines` field; PACTORA CI uses Node 22. The package documents Next.js bundler support for its WASM asset and import worker, but this still must pass PACTORA's own build before merge.
- The existing PACT-native editor and `docx` export remain available. This Word Studio is an additional DOCX editing path, not a claim of complete Microsoft Word fidelity. Unsupported OOXML features may still render differently or remain read-only.

### Other high-value candidates reviewed

| Project | License / capabilities | Decision |
| --- | --- | --- |
| [Inkbar](https://github.com/inkbar/inkbar) | MIT; React 19 PDF viewer/editor, text selection, annotations, comments, form filling and reviewed redaction marks. | Do not add as a direct dependency yet. The current core package declares Node >=22.3 and its documented asset/worker setup includes a Vite plugin. Next.js 15 compatibility and safe same-origin asset hosting need a proof-of-concept first. PACTORA already has PDF.js/pdf-lib tools, so avoid duplicating the PDF engine before validating a clear feature gap. |
| [OpenSheets](https://github.com/w0h1v/OpenSheets) | MIT; React 18/19 spreadsheet grid, formula evaluator, formatting, filters, XLSX/CSV, local version history and optional WebSocket collaboration. | Promising spreadsheet candidate, but hold adoption until release provenance is clear: the repository README inspected in this audit says it is not yet on npm, while the package manifest advertises version 2.1.0. Its relay does not decide who may access a sheet unless the host supplies an authorization hook. A PACTORA integration would need a tenant-scoped Supabase adapter and authorization checks; never expose its demo relay to organization data. |
| [a1sheet](https://github.com/iRajatDas/a1sheet) | MIT; React spreadsheet, formula engine, virtualized grid, XLSX/CSV import/export. | Reference only for now: the repository metadata shows no recent activity since August 2026 and no adoption signal; test and maintenance depth are not yet comparable to a production dependency. |
| [Folio](https://github.com/stella/folio) | Apache-2.0; paginated DOCX editor, tracked changes, comments and typed OOXML engine. | Strong alternative for future fidelity comparisons. It has a larger Rust/WASM/Bun monorepo and a more involved build/toolchain, so Extend React DOCX is the narrower first integration for this Next.js app. |
| [CasualOffice Docs](https://github.com/CasualOffice/docs) | Apache-2.0 app with an MIT editor subtree; paginated DOCX and Yjs/Hocuspocus collaboration. | Keep as a collaboration architecture reference. Its React 18/Vite app and separate collaboration server would require a larger adaptation than embedding a React editor package. |

### Integration discipline

- A feature described in an upstream README is a candidate capability, not proof it is enabled in PACTORA.
- Each new editor must pass PACTORA's own typecheck, lint, unit tests, browser checks and production build before being called integrated.
- Collaboration relays must enforce organization membership and per-document authorization on the server. Client-supplied organization IDs or guest identities are never authorization.
- Spreadsheet formulas must be parsed by a non-evaluating formula engine; do not use JavaScript `eval` or execute formulas as code.


## Workspace command palette — December 2026

- Added a PACTORA-native keyboard command palette to the organization workspace. `Ctrl+K` / `Cmd+K` opens it; Escape closes it; arrow keys and Enter navigate the filtered commands.
- The palette exposes organization modules and quick jumps to the existing document/contact creation areas. Finance, signing, native package, audit and team destinations are filtered using the same server-resolved role capabilities passed to the workspace shell; this is navigation convenience, not an authorization boundary. Destination pages continue to enforce their own server-side access checks.
- Search matching is local over command labels, descriptions and curated French keywords. It does not yet search tenant records such as invoice numbers, customer names or contracts; that requires a separately authorized server search endpoint.
- Implementation is a small PACTORA-owned React component and CSS, with interaction/accessibility patterns informed by [cmdk](https://github.com/dip/cmdk) (MIT). No cmdk dependency or upstream runtime code was added, avoiding package-lock churn and preserving PACTORA's design tokens.
- The upstream [cmdk README](https://github.com/dip/cmdk) documents keyboard navigation and accessible command-menu composition. PACTORA uses its own host-controlled navigation and role-filtered destinations.
