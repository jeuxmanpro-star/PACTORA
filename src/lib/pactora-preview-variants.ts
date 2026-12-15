export const PACTORA_PREVIEW_VARIANTS = [
  "/brand/link-preview-variants/pactora-preview-01.png",
  "/brand/link-preview-variants/pactora-preview-02.png",
  "/brand/link-preview-variants/pactora-preview-03.png",
  "/brand/link-preview-variants/pactora-preview-04.png",
  "/brand/link-preview-variants/pactora-preview-05.png",
  "/brand/link-preview-variants/pactora-preview-06.png",
  "/brand/link-preview-variants/pactora-preview-07.png",
  "/brand/link-preview-variants/pactora-preview-08.png",
  "/brand/link-preview-variants/pactora-preview-09.png",
] as const;

export function pactoraPreviewVariantIndex(value: string): number {
  // FNV-1a over the URL gives a stable, inexpensive distribution without randomness.
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % PACTORA_PREVIEW_VARIANTS.length;
}

export function selectPactoraPreviewVariant(value: string): {
  index: number;
  src: (typeof PACTORA_PREVIEW_VARIANTS)[number];
} {
  const index = pactoraPreviewVariantIndex(value);
  return { index, src: PACTORA_PREVIEW_VARIANTS[index] };
}
