# PACTORA Link Preview System

## Product experience
PACTORA enriches external URLs in contract evidence with a title, publisher, description, preview image and safe destination link. The reusable card is deliberately scoped to contract dossiers for now; the contract register keeps lightweight anchors so a large register cannot trigger a burst of external fetches.

The preview has three explicit states:
1. **Loading:** a branded panoramic cover is shown with a compact Liquid Glass status surface, restrained spinner and text skeletons. The loading indicator is progressive and does not block the contract dossier.
2. **Ready:** the remote publisher image is shown when available, followed by the extracted title, description and publisher. If the remote image is missing or fails, a branded visual fallback is shown.
3. **Unavailable:** the URL remains directly accessible, an explanatory message is shown, and the user can retry the preview without refreshing the whole dossier.

The glass treatment is limited to the transient loading status. Card content remains opaque and readable. Motion uses CSS transforms and opacity; the spinner and shimmer are disabled under prefers-reduced-motion. No WebGL scene or continuously running GPU effect is needed for this small, short-lived interaction.

## Brand artwork pool and selection policy
The supplied `PREVIEW.zip` contains ten PNG entries but only **nine unique images**: the two files named `Bannière corporate PACTORA et siège moderne.png` and `Bannière corporate PACTORA et siège moderne (1).png` are byte-for-byte identical. The nine unique artworks are treated as a curated brand pool, not as random interchangeable content.

Brand artwork is a fallback for missing or failed publisher images. A valid remote Open Graph image remains the primary preview for an external URL; replacing it with a PACTORA marketing banner would misrepresent the destination.

The assignment policy is deterministic: a normalized URL (and, where a product surface has a stable resource identity, that resource identity) maps to one stable artwork. This avoids the same URL appearing with different imagery across retries and chat crawlers. A simple random choice on every fetch is deliberately avoided because messaging platforms cache previews by URL and may retain the first fetched image.

If PACTORA later offers an explicit “change shared artwork” action, it must create a distinct PACTORA-owned share URL/version token for that selected variant. It must never rewrite arbitrary third-party destination URLs. This is the safe way to request a different social card for a subsequent share while respecting crawler caches.

The deterministic selector is implemented in `src/lib/pactora-preview-variants.ts`. The nine public WebP assets are the next required integration step; the selector must not be considered visually delivered until all nine files are committed and referenced by the loading and fallback states.

## Official social asset
The official PACTORA homepage/social identity must use one stable canonical Open Graph image. It must not rotate randomly per crawler request. The curated nine-image pool is for in-app branded fallbacks and explicit PACTORA share variants, not for unstable homepage metadata.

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
