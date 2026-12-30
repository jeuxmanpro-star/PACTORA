import { z } from "zod";

export const MAX_DOCUMENT_BYTES = 50 * 1024 * 1024;

export const allowedDocumentMimeTypes = [
  "application/pdf",
  "image/jpeg",
  "image/png",
  "image/webp",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "application/vnd.openxmlformats-officedocument.presentationml.presentation",
  "text/plain",
] as const;

export const documentTypeSchema = z.enum([
  "quote",
  "invoice",
  "receipt",
  "contract",
  "purchase_order",
  "delivery_note",
  "identity",
  "other",
]);

export const documentTitleSchema = z.string().trim().min(1).max(200);

export const documentFilenameSchema = z
  .string()
  .trim()
  .min(1)
  .max(255)
  .refine(
    (value) => !/[\\/\u0000-\u001f\u007f]/.test(value) && value !== "." && value !== "..",
    "Filename must be a single safe path segment.",
  );

export const documentUploadMetadataSchema = z.object({
  originalFilename: documentFilenameSchema,
  mimeType: z.enum(allowedDocumentMimeTypes),
  byteSize: z.number().int().positive().max(MAX_DOCUMENT_BYTES),
  checksumSha256: z.string().regex(/^[a-f0-9]{64}$/).optional(),
});

const uuidSchema = z.string().uuid();

export function buildDocumentStoragePath(input: {
  organizationId: string;
  documentId: string;
  versionId: string;
  filename: string;
}): string {
  const organizationId = uuidSchema.parse(input.organizationId);
  const documentId = uuidSchema.parse(input.documentId);
  const versionId = uuidSchema.parse(input.versionId);
  const filename = documentFilenameSchema.parse(input.filename);

  return `${organizationId}/${documentId}/${versionId}/${filename}`;
}

export function hasExpectedDocumentSignature(mimeType: string, bytes: Uint8Array): boolean {
  const startsWith = (...signature: number[]) => signature.every((byte, index) => bytes[index] === byte);
  switch (mimeType) {
    case "application/pdf":
      return startsWith(0x25, 0x50, 0x44, 0x46, 0x2d);
    case "image/jpeg":
      return startsWith(0xff, 0xd8, 0xff);
    case "image/png":
      return startsWith(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a);
    case "image/webp":
      return startsWith(0x52, 0x49, 0x46, 0x46)
        && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50;
    case "application/vnd.openxmlformats-officedocument.wordprocessingml.document": {
      const archiveListing = new TextDecoder("latin1").decode(bytes);
      return startsWith(0x50, 0x4b, 0x03, 0x04) && archiveListing.includes("[Content_Types].xml") && archiveListing.includes("word/document.xml");
    }
    case "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet": {
      const archiveListing = new TextDecoder("latin1").decode(bytes);
      return startsWith(0x50, 0x4b, 0x03, 0x04) && archiveListing.includes("[Content_Types].xml") && archiveListing.includes("xl/workbook.xml");
    }
    case "application/vnd.openxmlformats-officedocument.presentationml.presentation": {
      const archiveListing = new TextDecoder("latin1").decode(bytes);
      return startsWith(0x50, 0x4b, 0x03, 0x04) && archiveListing.includes("[Content_Types].xml") && archiveListing.includes("ppt/presentation.xml");
    }
    case "text/plain":
      if (bytes.length === 0 || bytes.includes(0)) return false;
      try {
        new TextDecoder("utf-8", { fatal: true }).decode(bytes);
        return true;
      } catch {
        return false;
      }
    default:
      return false;
  }
}
