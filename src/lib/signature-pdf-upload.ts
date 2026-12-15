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
  if (!fileName || fileName.length > 255 || !/\.pdf$/i.test(fileName)
    || /[\\/\\\\\\u0000-\\u001f\\u007f]/.test(fileName)) {
    throw new Error("The uploaded document must have a safe .pdf filename (1–255 characters).");
  }
  if (candidate.contentType.toLowerCase() !== "application/pdf") {
    throw new Error("The uploaded document must use the application/pdf media type.");
  }

  const { bytes } = candidate;
  if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0) {
    throw new Error("The uploaded PDF is empty or unreadable.");
  }
  if (bytes.byteLength > MAX_SIGNATURE_PDF_BYTES) {
    throw new Error("The uploaded PDF exceeds the 25 MiB limit.");
  }

  const prefix = new TextDecoder("latin1").decode(bytes.subarray(0, 16));
  const header = prefix.match(/^%PDF-(1\.[0-7]|2\.0)/);
  if (!header || !PDF_HEADER.test(header[0])) {
    throw new Error("The uploaded file does not begin with a supported PDF header.");
  }

  const tailStart = Math.max(0, bytes.byteLength - 1024);
  const tail = new TextDecoder("latin1").decode(bytes.subarray(tailStart));
  if (!PDF_EOF.test(tail)) {
    throw new Error("The uploaded PDF is missing its final %%EOF marker.");
  }

  return {
    fileName,
    mediaType: "application/pdf",
    byteLength: bytes.byteLength,
    pdfVersion: header[1],
    sha256: createHash("sha256").update(bytes).digest("hex"),
  };
}
