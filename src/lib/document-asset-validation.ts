export const DOCUMENT_ASSET_MAX_BYTES = 8 * 1024 * 1024;
export const DOCUMENT_ASSET_PDF_BRAND_MAX_BYTES = 2 * 1024 * 1024;
export const DOCUMENT_ASSET_MIME_TYPES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "application/pdf",
] as const;
export const DOCUMENT_ASSET_CATEGORIES = ["logo", "signature", "stamp", "background", "other"] as const;

export type DocumentAssetMime = (typeof DOCUMENT_ASSET_MIME_TYPES)[number];
export type DocumentAssetCategory = (typeof DOCUMENT_ASSET_CATEGORIES)[number];

export function detectDocumentAssetMime(bytes: Uint8Array): DocumentAssetMime | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
      bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (bytes.length >= 12 && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF" &&
      String.fromCharCode(...bytes.slice(8, 12)) === "WEBP") return "image/webp";
  if (bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-") return "application/pdf";
  return null;
}

export function isDocumentAssetCategoryCompatible(category: string, mime: string): boolean {
  if (!DOCUMENT_ASSET_CATEGORIES.includes(category as DocumentAssetCategory)) return false;
  if (!DOCUMENT_ASSET_MIME_TYPES.includes(mime as DocumentAssetMime)) return false;
  return category === "background" ? true : mime !== "application/pdf";
}

export function documentAssetExtension(mime: DocumentAssetMime): string {
  return mime === "image/png" ? "png" : mime === "image/jpeg" ? "jpg" : mime === "image/webp" ? "webp" : "pdf";
}

export function isDocumentAssetPdfBrandCompatible(category: string, mime: string, sizeBytes: number): boolean {
  return (category === "logo" || category === "stamp") &&
    (mime === "image/png" || mime === "image/jpeg") &&
    Number.isSafeInteger(sizeBytes) && sizeBytes > 0 && sizeBytes <= DOCUMENT_ASSET_PDF_BRAND_MAX_BYTES;
}
