# Electronic signature workspace

PACTORA treats signature graphics and electronic-signature evidence as separate capabilities.

## Signature image studio (implemented first block)

The reusable `SignatureImageStudio` browser component accepts PNG, JPEG and WebP photos up to 12 MiB and 20 megapixels. It estimates the paper tone from border pixels, removes the paper using a luminance-distance alpha mask, and exports a transparent PNG. Processing stays local to the browser; the source photo is not uploaded by this component. Ink color and cleanup threshold can be adjusted and reapplied to the retained original pixels.

The algorithm is tolerant of warm/off-white paper and antialiased ink. It is not a general-purpose AI segmentation model: shadows, ruled paper, colored backgrounds, faint ink and textured paper may require manual cleanup or a more advanced segmentation method. The original image is not modified.

## Existing PDF signing (implemented block)

The multi-page PDF studio uses PDF.js to render existing PDF pages and pdf-lib to add a transparent PNG/JPEG signature image to selected pages while retaining the original page tree and existing content. Users can navigate up to 100 pages, place one signature on each selected page, drag it, resize it and rotate it, then export a new PDF copy. The PDF.js worker is copied to the public asset directory during the npm postinstall step so the rendering worker matches the installed package version. The operation is a visual signature overlay; it does not by itself capture signer identity, consent or a qualified electronic signature.

## Image-page composition and PDF export (implemented fallback)

The signature placement studio currently accepts a single-page document image (PNG, JPEG or WebP) and a signature image. It supports drag positioning, scale, rotation and opacity controls. It composites the page and signature into a canvas, then builds a one-page PDF with an embedded JPEG image stream and a valid cross-reference table. PNG export is also available. The PDF is flattened/rasterized: the source page must be an image; existing multi-page PDF import, selectable text preservation, multi-page output and editable PDF form fields are not implemented yet.

## Planned editor capabilities

- Draw a signature with mouse, touch or stylus; undo, clear and choose ink width/color.
- Import, crop, rotate, scale, and position a signature on a PDF page.
- Add signer/date/name/initial fields and multiple signature zones.
- Keep an immutable original and create a new signed-document artifact.
- Export a flattened PDF and a separate transparent PNG.
- Generate an evidence report with document/version hash, signature artifact hash, signer consent, timestamps and event history.
- Support explicit decline, cancellation, reminders, expiry, audit export and public verification.
- Offer SVG tracing as an optional derived asset, never as a replacement for the source image.

## Trust and legal boundary

A transparent PNG is a reusable graphic, not proof that its owner signed a particular document. A signature request must bind consent and signer events to one immutable document version. A SHA-256 digest detects byte-level changes; it does not prove identity or legal qualification. Advanced or qualified signature status requires jurisdiction-specific identity assurance and, where applicable, an appropriate trust-service provider.


## Private organization signature library (new block)

The signature workspace includes a private `pactora-signature-assets` Storage bucket and an organization-scoped `signature_assets` registry. PNG, JPEG and WebP assets are limited to 5 MiB and 4,000 pixels per dimension. An upload starts as pending metadata, the object is uploaded beneath an organization/asset UUID path, and a database RPC finalizes the record only after confirming that the object exists. Pending objects are not readable by other members; ready assets can be read by active organization members through short-lived signed URLs. Client-side update/delete is not granted.

The workspace can import, preview and download saved signature images. The browser computes an SHA-256 digest during import for inventory metadata. This value is not yet a server-verified evidence digest: the future signing/evidence service must independently hash the stored bytes before relying on it. An image in this library remains a reusable graphic and does not prove signer identity, consent or legal qualification.


## Request lifecycle controls (new block)

Signature requests now have explicit database transitions for signer decline, organization-manager cancellation, and expiry. Decline is performed with the one-time bearer token and appends a `request.declined` event (with an optional bounded reason). Cancellation requires an authenticated organization manager and appends `request.cancelled`. A service-role-only batch function expires pending requests in bounded batches using row locks with `SKIP LOCKED`, then appends `request.expired` events. Ordinary clients receive no direct update privilege on request status or event history.

The batch expiry function is intended to be invoked by a trusted scheduled job; scheduling, notification delivery and signer-facing pages are still separate work. Expired requests remain pending until that trusted job runs, but the bearer-token signing and decline operations already reject requests whose expiry time has passed.
