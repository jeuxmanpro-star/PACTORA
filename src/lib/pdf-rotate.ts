import { degrees, PDFDocument } from "pdf-lib";

export const PDF_ROTATE_MAX_BYTES = 30 * 1024 * 1024;
export const PDF_ROTATE_MAX_PAGES = 500;

export class PdfRotateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfRotateError";
  }
}

export function normalizePdfRotation(value: number): number {
  if (!Number.isInteger(value) || value % 90 !== 0 || Math.abs(value) > 360) {
    throw new PdfRotateError("La rotation doit être un multiple de 90 degrés.");
  }
  return ((value % 360) + 360) % 360;
}

export function parsePdfRotationSelection(input: string, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > PDF_ROTATE_MAX_PAGES) {
    throw new PdfRotateError("Le document doit contenir entre 1 et 500 pages.");
  }
  const value = input.trim();
  if (!value || value.length > 2_000) {
    throw new PdfRotateError("Indiquez les pages à tourner, par exemple 1-3,5.");
  }
  const selected = new Set<number>();
  for (const part of value.split(",")) {
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(part.trim());
    if (!match) throw new PdfRotateError("Format invalide. Utilisez par exemple 1-3,5.");
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > pageCount) {
      throw new PdfRotateError(`Les pages doivent être comprises entre 1 et ${pageCount}.`);
    }
    for (let page = start; page <= end; page++) selected.add(page - 1);
    if (selected.size > PDF_ROTATE_MAX_PAGES) throw new PdfRotateError("La sélection dépasse 500 pages.");
  }
  return [...selected].sort((a, b) => a - b);
}

export async function rotatePdfPages(bytes: Uint8Array, selection: string, rotation: number): Promise<Uint8Array> {
  if (bytes.byteLength < 8 || bytes.byteLength > PDF_ROTATE_MAX_BYTES) {
    throw new PdfRotateError("Le PDF doit peser au maximum 30 Mo.");
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new PdfRotateError("Le fichier sélectionné n'est pas un PDF valide.");
  }
  const delta = normalizePdfRotation(rotation);
  if (delta === 0) throw new PdfRotateError("Choisissez une rotation de 90, 180 ou 270 degrés.");
  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new PdfRotateError("Le PDF est endommagé, illisible ou protégé par mot de passe.");
  }
  const indices = parsePdfRotationSelection(selection, document.getPageCount());
  for (const index of indices) {
    const page = document.getPage(index);
    const current = normalizePdfRotation(page.getRotation().angle);
    page.setRotation(degrees((current + delta) % 360));
  }
  document.setProducer("PACTORA PDF Studio");
  return document.save({ useObjectStreams: true });
}
