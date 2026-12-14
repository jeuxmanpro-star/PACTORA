# PACTORA Link Preview System

## Product experience
PACTORA enriches external URLs in contract evidence with a title, publisher, description, preview image and safe destination link. The reusable card is deliberately scoped to contract dossiers for now; the contract register keeps lightweight anchors so a large register cannot trigger a burst of external fetches.

The preview has three explicit states:
1. **Loading:** a branded panoramic cover is shown with a compact Liquid Glass status surface, restrained spinner and text skeletons. The loading indicator is progressive and does not block the contract dossier.
2. **Ready:** the remote publisher image is shown when available, followed by the extracted title, description and publisher. If the remote image is missing or fails, a branded visual fallback is shown.
3. **Unavailable:** the URL remains directly accessible, an explanatory message is shown, and the user can retry the preview without refreshing the whole dossier.

The glass treatment is limited to the transient loading status. Card content remains opaque and readable. Motion uses CSS transforms and opacity; the spinner and shimmer are disabled under prefers-reduced-motion. No WebGL scene or continuously running GPU effect is needed for this small, short-lived interaction.

## Official social asset
The generated corporate banner supplied in the PREVIEW archive has been reviewed and selected: the full-bleed glass-office composition with the PACTORA wordmark, diagonal violet/blue signature and daylight sky. Its final repository asset still needs to be added before the loading component and social metadata can reference that exact artwork. The existing Next.js social image metadata route remains the current fallback until that binary asset is committed.

## Request flow
1. An authenticated PACTORA user submits a URL to `GET /api/link-preview?url=...`.
2. The URL is normalized and restricted to HTTP/HTTPS, standard ports, domain hostnames and a maximum length.
3. The API checks a metadata cache scoped to the active organization. Cache misses consume one of 30 daily preview fetches per user.
4. A server-side fetcher resolves DNS, rejects non-public IPv4/IPv6 addresses, pins the selected public IP for the TCP connection, limits redirects, blocks HTTPS-to-HTTP downgrade, enforces a timeout and caps HTML at 512 KiB.
5. Only Open Graph, Twitter and standard description/title metadata are extracted. Text is decoded, stripped of control characters and length-limited.
6. Metadata is cached for 24 hours. Remote images are never loaded directly by the browser: `/api/link-preview/image` only proxies image URLs already present in the cache, revalidates DNS and redirects, allows JPEG/PNG/WebP/AVIF only, and caps images at 256 KiB.

## Security controls
- Authenticated access to metadata and image endpoints.
- 30 uncached metadata fetches per user per UTC day and 100 image-proxy fetches per user per UTC day, enforced atomically in independent PostgreSQL counters.
- Service-role-only organization-scoped metadata cache; no direct cache or quota-table access from browser roles.
- Reject localhost, private, loopback, link-local, carrier-grade NAT, documentation, multicast, reserved and non-global IP ranges.
- Resolve and pin DNS per request; repeat validation on every redirect and image fetch.
- No cookies, authorization headers, JavaScript execution, arbitrary ports, SVG images or remote HTML insertion.
- Remote metadata is treated as untrusted plain text. External links open with `noopener noreferrer`.

## Current integration
The reusable preview card lives in `src/components/link-preview-card.tsx` and is integrated into contract evidence links in the dedicated contract dossier. It cancels obsolete requests when its URL or organization changes, never navigates to unsafe schemes, uses a same-origin image proxy, and exposes a retry action after an unavailable response.

The cache uses the exact composite conflict target `organization_id,url_hash`, matching its PostgreSQL primary key. A metadata cache hit is organization-scoped and does not consume the metadata quota. A metadata cache miss consumes one metadata quota unit before the remote fetch. Each image-proxy fetch consumes a separate image quota unit after the server confirms that the URL is present in the active organization's cache. Both limits are isolated by user and UTC day. A 429 response reports the exact remaining seconds until the next UTC day.

## Operational boundaries
The cache stores metadata, not remote page bodies or image bytes. Expired cache cleanup and distributed request telemetry are separate operational concerns. No production database migration or external payment integration is part of this system.
