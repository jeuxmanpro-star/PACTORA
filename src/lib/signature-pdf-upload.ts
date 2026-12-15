import { createHash } from "node:crypto";

export const MAX_SIGNATURE_PDF_BYTES = 25 * 1024 * 1024;
const PDF_HEADER = /^%PDF-(1\.[0-7]|2\.0)$/;
const PDF_EOF = /%%EOF[\t\n\f\r ]*$/;

export interface PdfUploadCandidate {
  fileName: string;
  contentType: string;
  bytes: Uint8Array;
}

export interface InspectedPdfUpload {
  fileName: string;
  mediaType: "application/pdf";
  byteLength: number;
  pdfVersion: string;
  sha256: string;
}

/**
 * Strict pre-storage checks for a user-supplied PDF.
 *
 * This is an upload gate, not a full PDF parser: it does not prove that every
 * object, cross-reference table, page tree, embedded file or signature is valid.
 * A real parser must still open the file before rendering or finalization.
 */
export function inspectPdfUpload(candidate: PdfUploadCandidate): InspectedPdfUpload {
  const fileName = candidate.fileName.trim();
  const hasUnsafeFilenameCharacter = fileName.includes("/") || fileName.includes("\\")
    || [...fileName].some((character) => {
      const code = character.charCodeAt(0);
      return code < 32 || code === 127;
    });
  if (!fileName || fileName.length > 255 || !/\.pdf$/i.test(fileName) || hasUnsafeFilenameCharacter) {
    throw new Error("The uploaded document must have a safe .pdf filename (1–255 characters).");
  }
