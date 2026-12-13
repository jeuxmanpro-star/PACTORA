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
