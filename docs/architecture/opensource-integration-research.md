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
