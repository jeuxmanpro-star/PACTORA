export const EXPENSE_EVIDENCE_MAX_BYTES = 6 * 1024 * 1024;

const EXTENSIONS = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "application/pdf": "pdf",
} as const;

export type ExpenseEvidenceMime = keyof typeof EXTENSIONS;

export function expenseEvidenceExtension(mime: string): string {
  return Object.hasOwn(EXTENSIONS, mime) ? EXTENSIONS[mime as ExpenseEvidenceMime] : "bin";
}

export function isSupportedExpenseEvidence(mime: string, bytes: Uint8Array): mime is ExpenseEvidenceMime {
  if (!Object.hasOwn(EXTENSIONS, mime) || bytes.length < 1 || bytes.length > EXPENSE_EVIDENCE_MAX_BYTES) return false;
  if (mime === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === "image/png") return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((value, index) => bytes[index] === value);
  if (mime === "image/webp") return bytes.length >= 12
    && String.fromCharCode(...bytes.slice(0, 4)) === "RIFF"
    && String.fromCharCode(...bytes.slice(8, 12)) === "WEBP";
  if (mime === "application/pdf") return bytes.length >= 5 && String.fromCharCode(...bytes.slice(0, 5)) === "%PDF-";
  return false;
}

export function sanitizeExpenseEvidenceFilename(filename: string, extension: string): string {
  const safe = filename.replace(/[\\/\u0000-\u001f\u007f]/g, "_").trim().slice(0, 180);
  return safe || "justificatif." + extension;
}
