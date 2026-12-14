# PACTORA Link Preview System

## Scope
PACTORA enriches external URLs in contract evidence with a title, publisher, description and optional preview image. The same endpoint can be reused by future messaging, notes and document-sharing surfaces. The system does not execute remote JavaScript and does not render remote HTML.

## Request flow
1. An authenticated PACTORA user submits a URL to `GET /api/link-preview?url=...`.
2. The URL is normalized and restricted to HTTP/HTTPS, standard ports, domain hostnames and a maximum length.
3. The API checks a metadata cache scoped to the active organization. Cache misses consume one of 30 daily preview fetches per user.
4. A server-side fetcher resolves DNS, rejects non-public IPv4/IPv6 addresses, pins the selected public IP for the TCP connection, limits redirects, blocks HTTPS-to-HTTP downgrade, enforces a timeout and caps HTML at 512 KiB.
5. Only Open Graph, Twitter and standard description/title metadata are extracted. Text is decoded, stripped of control characters and length-limited.
6. Metadata is cached for 24 hours. Remote images are never loaded directly by the browser: `/api/link-preview/image` only proxies image URLs already present in the cache, revalidates DNS and redirects, allows JPEG/PNG/WebP/AVIF only, and caps images at 256 KiB. Image requests have a separate daily budget.

## Security controls
- Authenticated access to metadata and image endpoints.
- 30 uncached metadata fetches per user per UTC day and 100 image-proxy fetches per user per UTC day, enforced atomically in independent PostgreSQL counters.
- Service-role-only organization-scoped metadata cache; no direct cache or quota-table access from browser roles.
- Reject localhost, private, loopback, link-local, carrier-grade NAT, documentation, multicast, reserved and non-global IP ranges.
- Resolve and pin DNS per request; repeat validation on every redirect and image fetch.
- No cookies, authorization headers, JavaScript execution, arbitrary ports, SVG images or remote HTML insertion.
- Remote metadata is treated as untrusted plain text. External links open with `noopener noreferrer`.

## Current integration
The reusable preview card lives in `src/components/link-preview-card.tsx` and is currently integrated into contract evidence links in the dedicated contract dossier; the register keeps lightweight external-link anchors to avoid triggering many preview requests at once. It has a safe HTTP(S)-only fallback and a first-letter monogram when remote images are unavailable.

The cache uses the exact composite conflict target `organization_id,url_hash`, matching its PostgreSQL primary key. A metadata cache hit is organization-scoped and does not consume the metadata quota. A metadata cache miss consumes one metadata quota unit before the remote fetch. Each image-proxy fetch consumes a separate image quota unit after the server confirms that the URL is present in the active organization's cache. Both limits are isolated by user and UTC day. A 429 response reports the exact remaining seconds until the next UTC day.

The root app exposes a branded 1200×630 Open Graph and Twitter social image through Next.js image metadata routes. The banner is generated from the PACTORA wordmark, the official mark silhouette and the mineral sage/clay palette; it does not depend on third-party fonts or remote assets.

## Operational boundaries
The cache stores metadata, not remote page bodies or image bytes. Expired cache cleanup and distributed request telemetry are future operational improvements. The image proxy re-fetches the remote image on a cache miss at the browser level; the browser itself receives only a same-origin PACTORA URL.
