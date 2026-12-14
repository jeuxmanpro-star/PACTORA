/**
 * Stable brand-preview assignment.
 *
 * A URL always maps to the same artwork so chat/social crawlers do not see
 * an image that changes between retries. The nine entries are the unique
 * artworks found in the supplied PREVIEW archive (one of its ten files was
 * a byte-for-byte duplicate).
 */
export const PACTORA_PREVIEW_VARIANTS = [
  "/brand/preview/variant-01.webp",
  "/brand/preview/variant-02.webp",
  "/brand/preview/variant-03.webp",
  "/brand/preview/variant-04.webp",
  "/brand/preview/variant-05.webp",
  "/brand/preview/variant-06.webp",
  "/brand/preview/variant-07.webp",
  "/brand/preview/variant-08.webp",
  "/brand/preview/variant-09.webp",
] as const;

export function getPactoraPreviewVariant(seed: string): number {
  // FNV-1a over UTF-16 code units: deterministic in browser and server,
  // inexpensive, and intentionally not a security or identity primitive.
  let hash = 0x811c9dc5;
  for (let index = 0; index < seed.length; index += 1) {
    hash ^= seed.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % PACTORA_PREVIEW_VARIANTS.length;
}

export function getPactoraPreviewImage(seed: string): string {
  return PACTORA_PREVIEW_VARIANTS[getPactoraPreviewVariant(seed)];
}
