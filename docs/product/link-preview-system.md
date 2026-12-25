# PACTORA Link Preview System

## Product intent
PACTORA enriches external links with a real visual preview while preserving a dependable plain-link fallback. The experience is designed as three explicit states: branded loading, enriched preview, and unavailable/error. It is intended for contract evidence today and reusable in future messages, notes and document-sharing surfaces.

## Experience states
1. **Loading:** a PACTORA-branded skeleton, orbital mark and restrained glass-inspired shimmer. The skeleton reserves the final card's space to reduce layout shift.
2. **Ready:** a wide image banner (native Open Graph/Twitter image when available), publisher, title, concise description and a clear open-link action. The image is proxied through PACTORA; remote HTML is never rendered.
3. **Unavailable:** a clear status, explanatory message, safe external link when the original URL is HTTP(S), and an explicit retry action.

The loading motion is CSS-only and uses transform/opacity. It respects `prefers-reduced-motion`, `prefers-reduced-transparency` and forced-colors. Glass is limited to a small publisher chip; the main card and its text remain opaque and readable. WebGL is intentionally not used for a simple metadata card: it adds a rendering/runtime cost without improving the information architecture.

## Request flow
1. An authenticated PACTORA user submits a URL to `GET /api/link-preview?url=...`.
2. The URL is normalized and restricted to HTTP/HTTPS, standard ports, domain hostnames and a maximum length.
3. The API checks a metadata cache scoped to the active organization. Cache misses consume one of 30 daily preview fetches per user.
4. A server-side fetcher resolves DNS, rejects non-public IPv4/IPv6 addresses, pins the selected public IP for the TCP connection, limits redirects, blocks HTTPS-to-HTTP downgrade, enforces a timeout and caps HTML at 512 KiB.
5. Only Open Graph, Twitter and standard description/title metadata are extracted. Text is decoded, stripped of control characters and length-limited.
6. Metadata is cached for 24 hours. Remote images are never loaded directly by the browser: `/api/link-preview/image` only proxies image URLs already present in the cache, revalidates DNS and redirects, allows JPEG/PNG/WebP/AVIF only, and caps images at 256 KiB.

## Security controls
- Authenticated access to metadata and image endpoints.
- 30 uncached metadata fetches and 100 image-proxy fetches per user per UTC day, enforced atomically in separate PostgreSQL ledgers. Exhausting one budget does not consume or block the other.
- Service-role-only organization-scoped metadata cache; no direct cache or quota-table access from browser roles.
- Reject localhost, private, loopback, link-local, carrier-grade NAT, documentation, multicast, reserved and non-global IP ranges.
- Resolve and pin DNS per request; repeat validation on every redirect and image fetch.
- No cookies, authorization headers, JavaScript execution, arbitrary ports, SVG images or remote HTML insertion.
- Remote metadata is treated as untrusted plain text. External links open with `noopener noreferrer`.

## Current integration
The preview card is integrated into contract evidence links in the dedicated contract dossier; the register keeps lightweight external-link anchors to avoid triggering many preview requests at once. The client cancels stale requests when either URL or organization changes, retries short-lived in-flight conflicts, exposes a manual retry, and preserves a safe external URL if metadata is unavailable.

## Operational boundaries
The cache stores metadata, not remote page bodies or image bytes. A bounded retention RPC removes expired cache entries and metadata and image-proxy quota counters older than the configured retention window. A daily Vercel cron invokes it with a service-role credential; the endpoint is protected by a constant-time CRON_SECRET check. Distributed request telemetry remains a future operational improvement. The image proxy fetches only image URLs already present in the active organization cache. Browser caching is private and bounded; each origin fetch is counted against the independent 100-request daily image budget. The browser itself receives only a same-origin PACTORA URL.

## Retention and scheduled maintenance
- `cleanup_link_preview_data(cache_batch, usage_retention_days, usage_batch)` is callable only by the Supabase service role.
- Expired cache entries are deleted in batches of at most 1,000 rows; quota counters older than the configured 30–3,650-day retention window are deleted in batches of at most 5,000 rows.
- Both deletes use indexed ordering and `FOR UPDATE SKIP LOCKED`, so concurrent maintenance workers do not block each other or process the same row.
- `GET /api/cron/link-preview-cleanup` runs a bounded number of batches and is protected by the same constant-time `CRON_SECRET` contract as other scheduled maintenance.
- The Vercel schedule runs daily at 02:31 UTC. No live scheduler or production environment has been configured by this repository change.

## Concurrent request coordination
- A tenant-and-URL scoped database lease ensures only one request fetches a given external page at a time.
- The lease is acquired atomically before quota consumption. Concurrent requests wait briefly for the winning request's cache write and reuse its result without consuming quota.
- If the owner does not finish promptly, duplicate callers receive HTTP 409 with a short retry hint instead of starting a second remote fetch.
- Leases expire automatically after 15 seconds and can be recovered after a crashed worker. Only the service role can acquire or release them; release is owner-token scoped.
- This coordination is per organization and URL hash; it does not share cached metadata across tenants.
