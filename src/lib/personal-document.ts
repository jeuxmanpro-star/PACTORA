import { z } from "zod";
import {
  MAX_DOCUMENT_BYTES,
  allowedDocumentMimeTypes,
  documentFilenameSchema,
  documentUploadMetadataSchema,
  hasExpectedDocumentSignature,
} from "@/lib/document";

export { MAX_DOCUMENT_BYTES, allowedDocumentMimeTypes, documentUploadMetadataSchema, hasExpectedDocumentSignature };

export const personalDocumentCategorySchema = z.enum([
  "identity","education","employment","finance","health_admin","housing","legal","certificate","other",
]);
export const personalDocumentTitleSchema = z.string().trim().min(2).max(160);
export const personalDocumentDescriptionSchema = z.string().trim().max(2000).optional();
export const personalDocumentExpirySchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/).refine((value) => {
  const parsed = new Date(value + "T00:00:00.000Z");
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}, "Date calendrier invalide.").optional().or(z.literal(""));

export function buildPersonalDocumentStoragePath(input: {
  userId: string; documentId: string; versionId: string; filename: string;
}) {
  const uuid = z.string().uuid();
  const userId = uuid.parse(input.userId);
  const documentId = uuid.parse(input.documentId);
  const versionId = uuid.parse(input.versionId);
  const filename = documentFilenameSchema.parse(input.filename);
  return `${userId}/${documentId}/${versionId}/${filename}`;
}
