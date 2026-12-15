# PACTORA Link Preview System

## Scope and product contract

This system has two distinct surfaces:

1. **In-product preview cards** for URLs attached to contract evidence. They are interactive application UI and can animate while loading.
2. **Public social previews** for PACTORA-owned URLs. These are static metadata and image responses read by external crawlers.

The system currently uses **one canonical PACTORA brand banner**. There is no rotation, random selection, URL hashing, or per-request image variation. The same canonical image is served consistently so crawler caches do not produce inconsistent branding.

The selected final artwork is a full-bleed 1200 × 630 image. The binary asset must be committed at `public/brand/pactora-social-preview.jpg`; until that exact file is present in the repository, the social image is not considered fully integrated. The current generated `src/app/social-image.tsx` is a temporary code-generated fallback and must be replaced by the approved binary artwork before release.

## In-product preview states

1. **Loading:** one branded banner is shown with a compact Liquid Glass status surface, restrained spinner and text skeletons. CSS animation uses transforms and opacity. It is not a WebGL scene and does not run continuously after loading.
2. **Ready:** the remote publisher image is shown when available, followed by extracted title, description and publisher. If the remote image is missing or fails, the one canonical PACTORA banner is used as fallback.
3. **Unavailable:** the same PACTORA banner remains visible, with a restrained glass status label, an explanatory message, a direct destination link and a retry action. The user can retry without refreshing the dossier.

The glass treatment is limited to the transient loading status. Card content remains opaque and readable. Motion is disabled under `prefers-reduced-motion`. The UI is responsive and keyboard accessible.

## Public social preview behavior and platform limits

PACTORA emits server-rendered Open Graph and Twitter metadata. The crawler must be able to fetch the page and image over public HTTPS without authentication, and the metadata must exist in the initial HTML response (not be injected only by client-side JavaScript). The configured metadata origin is normalized to its HTTPS origin in production; loopback HTTP is permitted only for local development. Reserved suffixes (`.test`, `.invalid`, `.example`, `.onion`) and single-label hostnames are rejected so staging placeholders cannot leak into public canonical URLs. Private/local hostnames, reserved test/example/onion suffixes, single-label hosts, IP-literal origins (including legacy numeric IPv4 spellings), credentials, query strings and fragments are rejected.

- **WhatsApp:** uses page metadata to attempt link previews in chats/status, subject to its crawler, cache and user settings. Preview display is best-effort, not guaranteed.
- **Facebook / Messenger:** use Meta's crawler and Open Graph metadata; cached previews may remain stale until the platform refreshes them.
- **Instagram:** a link preview may appear in supported Direct-message contexts, but ordinary captions/comments and every sharing surface do not behave like universal website-preview cards. PACTORA cannot force an image card into an Instagram feed post.
- **TikTok:** PACTORA can provide a canonical URL and Open Graph metadata, but TikTok controls its own link surfaces. There is no universal website Open Graph card that PACTORA can force into every TikTok post, bio or message.
- **LinkedIn:** can read Open Graph metadata for supported shared URLs, subject to crawler access and cached data.
- **Smaller or unfamiliar platforms (including a service called Rupay):** behavior is unknown until that platform is identified and tested. If it fetches standard Open Graph tags, the banner can appear; if it ignores those tags or blocks crawlers, PACTORA cannot force a preview.

The Open Graph protocol defines `og:title`, `og:type`, `og:image` and `og:url` as core properties, with optional image dimensions, MIME type and alt text. Each social platform remains responsible for whether and how it renders them.

## Request flow

1. An authenticated PACTORA user submits an external URL to `GET /api/link-preview?url=...`.
2. The URL is normalized and restricted to HTTP/HTTPS, standard ports, domain hostnames and a maximum length.
3. The API checks a metadata cache scoped to the active organization. Cache misses consume one of 30 daily preview fetches per user.
4. A server-side fetcher resolves DNS, rejects non-public IPv4/IPv6 addresses, pins the selected public IP for the TCP connection, limits redirects, blocks HTTPS-to-HTTP downgrade, enforces a timeout and caps HTML at 512 KiB.
5. Only Open Graph, Twitter and standard description/title metadata are extracted. Text is decoded, stripped of control characters and length-limited.
6. Metadata is cached for 24 hours. Remote images are never loaded directly by the browser: `/api/link-preview/image` only proxies image URLs already present in the cache, revalidates DNS and redirects, allows JPEG/PNG/WebP/AVIF only, and caps images at 256 KiB.

## Security controls

- Authenticated access to metadata and image endpoints.
- API responses containing organization-scoped metadata or proxied evidence imagery use `Cache-Control: private, no-store`; the server-side 24-hour metadata cache remains separate. This prevents browser/shared-device caches from retaining organization content after a user switches accounts or loses membership.
- 30 uncached metadata fetches per user per UTC day and 100 image-proxy fetches per user per UTC day, enforced atomically in independent PostgreSQL counters.
- Service-role-only organization-scoped metadata cache; no direct cache or quota-table access from browser roles.
- Reject localhost, private, loopback, link-local, carrier-grade NAT, documentation, multicast, reserved and non-global IP ranges.
- Resolve and pin DNS per request; repeat validation on every redirect and image fetch.
- No cookies, authorization headers, JavaScript execution, arbitrary ports, SVG images or remote HTML insertion.
- Remote metadata is treated as untrusted plain text. External links open with `noopener noreferrer`.

## Current integration

The reusable preview card lives in `src/components/link-preview-card.tsx` and is integrated into contract evidence links in the dedicated contract dossier. It cancels obsolete requests when its URL or organization changes, never navigates to unsafe schemes, uses a same-origin image proxy, and exposes a retry action after an unavailable response.

The cache uses the exact composite conflict target `organization_id,url_hash`, matching its PostgreSQL primary key. A metadata cache hit is organization-scoped and does not consume the metadata quota. A metadata cache miss consumes one metadata quota unit before the remote fetch. Each image-proxy fetch consumes a separate image quota unit after the server confirms that the URL is present in the active organization's cache. Both limits are isolated by user and UTC day. A 429 response reports the exact remaining seconds until the next UTC day.

## Operational boundaries and release checklist

- Commit the approved single 1200 × 630 PACTORA banner to `public/brand/pactora-social-preview.jpg`.
- Replace the temporary code-generated social image with that exact static asset for both Open Graph and Twitter metadata.
- Ensure the image is publicly reachable without authentication and returns the correct JPEG content type.
- Validate the public page with Meta Sharing Debugger and LinkedIn Post Inspector where available.
- Test actual WhatsApp sharing from a real client; platform previews cannot be guaranteed by CI alone.
- Verify canonical URL, absolute image URL, title, description, image dimensions and alt text in the raw server-rendered HTML.
- Do not claim universal preview support on TikTok, Instagram feed surfaces or unknown services. Validate each service independently.
- No production database migration or external payment integration is part of this system.
