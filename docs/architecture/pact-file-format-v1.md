# PACTORA document package (.pact) — format v1

Status: implemented format contract for the first interoperable PACTORA package.
MIME type: `application/vnd.pactora.document`
File extension: `.pact`

## 1. Purpose

A `.pact` file is an editable, portable package for a PACTORA document or reusable document template. It preserves structured content and the local assets required to render that content: images, logos and stamp artwork. It is not a replacement for PDF, and it is not an executable application.

The package must be usable offline for preview and must be exportable to standard formats. Importing a package must never run code or fetch remote resources.

## 2. Container layout

Version 1 uses a ZIP container with UTF-8 entry names:

```text
example.pact
├── manifest.json
└── assets/
    ├── logo.png
    ├── stamp-approved.png
    └── image-01.jpg
```

Rules:

- `manifest.json` is mandatory and must be at the archive root.
- All asset paths are relative to the archive root and begin with `assets/`.
- Paths use forward slashes, are case-sensitive and are normalized before lookup.
- Absolute paths, drive letters, backslashes, empty segments, `.`, `..`, NUL bytes and duplicate normalized paths are invalid.
- No symlinks, nested archives, executable files, scripts, macros or embedded HTML are permitted.
- Unknown optional manifest fields may be ignored only when the schema marks them as extensible; unknown major format versions must be rejected.

## 3. Manifest contract

The manifest contains:

- `format`: constant `pactora.document`.
- `formatVersion`: semantic integer major version; v1 is `1`.
- `createdAt`: ISO-8601 UTC timestamp.
- `producer`: application name and version.
- `document`: stable document identity, title, document kind, locale, currency (optional), page definitions and ordered elements.
- `assets`: archive path, media type, byte size and SHA-256 digest for every embedded asset.
- `metadata`: optional user-authored tags and non-sensitive descriptive metadata.

The manifest is UTF-8 JSON. The application must reject invalid UTF-8, duplicate JSON keys, malformed JSON, unsupported versions, unknown element kinds and invalid references.

## 4. Document model

A document contains one or more pages. Each page declares its physical dimensions in points (1 point = 1/72 inch), orientation and optional background. Elements are positioned in page coordinates with an origin at the top-left.

Supported v1 element kinds:

- `text`: plain text, typography, color, alignment and bounded text box.
- `image`: reference to an embedded asset, fit mode, opacity and transform.
- `shape`: rectangle, ellipse or line with fill and stroke.
- `stamp`: a visual stamp asset with placement, opacity and rotation.
- `table`: rows and cells with explicit text and style values.

Every element has a stable ID, a page-local position, dimensions, rotation and z-index. Element IDs must be unique within a document. Coordinates and dimensions must be finite numbers; width and height must be positive and bounded by the page limits. Rendering must clip or reject content outside the supported page bounds rather than allocate unbounded canvases.

Text is plain text in v1. HTML, Markdown, CSS, scripts and arbitrary SVG markup are not interpreted. SVG assets, if supported by a future implementation, must be sanitized and rasterized in a controlled renderer before use.

## 5. Asset integrity

Every asset entry must match exactly one archive entry. The declared byte size and SHA-256 digest are verified against the extracted bytes before the asset is made available to the renderer. Unreferenced assets may be retained on import but must be reported to the user; they must not be silently executed or uploaded.

The renderer must use the declared media type only after checking the file signature. The filename extension is not a trusted media-type signal. V1 asset types are PNG, JPEG and WebP. Fonts are referenced by family name and use installed, approved fallback fonts; font binaries are not embedded in v1.

## 6. Resource limits

Initial implementation limits:

- Maximum compressed package: 50 MiB.
- Maximum total uncompressed content: 100 MiB.
- Maximum archive entries: 201 (manifest plus 200 assets).
- Maximum single asset: 10 MiB.
- Maximum pages: 100.
- Maximum elements per document: 5,000.
- Maximum JSON manifest: 5 MiB.
- Maximum nesting depth: 32.
- Reject encrypted ZIP entries, unsupported compression methods, ZIP64 until explicitly enabled, malformed central directories and suspicious compression ratios.

Limits must be enforced while streaming and before allocating the full uncompressed payload. These are product defaults and may be lowered by server policy.

## 7. Import and export behavior

Import is a validation pipeline:

1. Enforce compressed size and archive entry limits.
2. Inspect the ZIP central directory and reject unsafe paths, duplicate entries, symlinks and unsupported features.
3. Read and validate `manifest.json` against the v1 schema.
4. Validate all asset references and resource limits.
5. Verify asset signatures, byte sizes and SHA-256 digests.
6. Build a normalized in-memory document model.
7. Show a preview and a clear validation report before the user saves it to a workspace.

A failed import must not create a partial document, upload orphaned assets or mutate an existing document.

Export must produce a deterministic logical package: stable JSON property ordering, normalized asset paths and stable element ordering. ZIP timestamps may be normalized for reproducible output. Re-exporting an imported package must preserve document semantics even if byte-for-byte equality is not possible.

## 8. Storage and tenant security

A `.pact` file is untrusted input. Server-side authorization and the existing PACTORA tenant model remain authoritative.

- Resolve the authenticated actor and active organization on the server.
- Never authorize from a client-provided organization ID.
- Store uploaded packages in private storage using the existing organization/document/version path conventions.
- Do not expose public object URLs by default.
- Do not allow a package to overwrite an existing immutable document version.
- Record import/export events in the audit trail where the operation changes workspace state.
- Re-check membership and role at the time of persistence.
- Do not trust manifest creator, owner, signature or organization claims as identity evidence.

A package-level digest provides integrity checking, not authorship, trusted timestamping or a legal signature. Digital signatures and encryption are explicitly out of scope for v1.

## 9. Compatibility and recovery

The native compatibility inspector lives in `src/lib/pact-compatibility.ts`. It classifies manifests as supported, requiring migration, newer than the installed reader, or invalid before the import pipeline interprets document content.

- The current reader supports format version 1.
- A newer version is rejected with an update-required message; it is never opened using older assumptions.
- An older version is eligible for migration only after an explicit, reviewed migration function is implemented for that source version.
- The current implementation does not invent a v0 schema or claim to migrate formats that have never been released.
- Compatibility inspection is read-only. Migration must produce a separate normalized manifest and must not mutate the original package bytes.
- PDF remains the stable presentation/export format.
- Future incompatible changes require a new major `formatVersion`.
- Readers may support older versions through explicit migrations, but must never silently reinterpret an unknown version.
- If a package contains unsupported optional metadata, preserve it when safe or report that it will be discarded.
- A plain PDF export must remain available so users are not locked into PACTORA.

### Enregistrement versionné et concurrence

L’enregistrement d’un document natif utilise `register_pact_document_version_atomic`. Le Studio transmet le numéro et le SHA-256 de la version qu’il a chargée. La transaction verrouille le document, compare ces deux valeurs à la dernière version enregistrée, puis insère la nouvelle version. Deux éditeurs qui sauvegardent simultanément ne peuvent donc pas écraser silencieusement le travail de l’autre : le second reçoit un conflit et doit recharger le document. Si l’indexation échoue après le téléversement, l’API tente de supprimer l’objet non enregistré.

La transaction SQL est fournie dans `20261220203000_atomic_pact_document_version_save.sql`. Elle doit être appliquée à la base avant que ce parcours de sauvegarde soit opérationnel en environnement déployé.

### Manifest diagnostics

`src/lib/pact-validation.ts` exposes `inspectPactManifest`, a read-only diagnostic pass that can return multiple issues in one report. Each issue has a stable code, a JSON-style path, a French explanation and a severity. This is intended for import previews and support tooling; the package engine remains authoritative for ZIP structure, cryptographic hashes and byte-level media verification. The diagnostic pass does not repair or mutate a manifest.

### Comparaison sémantique des versions

`src/lib/pact-version-diff.ts` compare deux manifestes natifs par identifiants stables de pages et d’éléments. Le rapport distingue les pages ajoutées, supprimées ou modifiées, ainsi que les éléments ajoutés, supprimés ou modifiés. Pour un élément modifié, il expose les champs concernés et une catégorie (contenu, disposition, style, structure ou métadonnées), avec les valeurs avant/après. Le titre du document est comparé séparément.

Cette comparaison est en lecture seule : elle ne modifie ni les manifestes ni les ressources binaires. Elle suppose que les deux manifestes ont déjà été validés par le lecteur .pact. Elle ne constitue pas une fusion automatique et ne restaure aucune version à elle seule.

## 10. Acceptance checklist for implementation

- [ ] ZIP inspection rejects traversal, duplicate paths, symlinks and encrypted entries.
- [ ] Manifest schema and version validation are strict.
- [ ] Asset media signatures, lengths and SHA-256 digests are verified.
- [ ] Resource limits are enforced before large allocations.
- [ ] Malformed packages fail without partial persistence.
- [ ] Tenant authorization is checked server-side.
- [ ] Import preview explains errors and warnings in accessible language.
- [ ] Export/import round-trip preserves pages, elements and assets.
- [ ] Unit tests cover valid packages, malformed ZIPs, tampering and resource-limit boundaries.
- [ ] PostgreSQL/Supabase tests cover tenant isolation and immutable version behavior.
- [ ] Browser tests exercise the complete import-preview-save-export journey.

## 11. Deliberate v1 exclusions

V1 does not claim to provide collaborative real-time editing, encrypted packages, cryptographic signatures, embedded fonts, arbitrary plugins, executable widgets, remote asset fetching or guaranteed pixel-identical rendering across every device. Those capabilities require separate threat models and compatibility contracts.
