import { PDFDocument } from "pdf-lib";

export const PDF_ORGANIZE_MAX_BYTES = 30 * 1024 * 1024;
export const PDF_ORGANIZE_MAX_PAGES = 500;

export class PdfOrganizeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfOrganizeError";
  }
}

/** Validate a 1-based page order. Repeated pages are rejected; omitted pages are deleted. */
export function validatePdfPageOrder(order: unknown, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > PDF_ORGANIZE_MAX_PAGES) {
    throw new PdfOrganizeError("Le document doit contenir entre 1 et 500 pages.");
  }
  if (!Array.isArray(order) || order.length < 1 || order.length > pageCount) {
    throw new PdfOrganizeError("Conservez au moins une page et vérifiez l’ordre choisi.");
  }
  const seen = new Set<number>();
  for (const value of order) {
    if (!Number.isSafeInteger(value) || value < 1 || value > pageCount || seen.has(value)) {
      throw new PdfOrganizeError("L’ordre contient un numéro de page invalide ou en double.");
    }
    seen.add(value);
  }
  return order.map((page) => page - 1);
}

export async function organizePdfPages(bytes: Uint8Array, order: unknown): Promise<Uint8Array> {
  if (bytes.byteLength < 8 || bytes.byteLength > PDF_ORGANIZE_MAX_BYTES) {
    throw new PdfOrganizeError("Le PDF doit peser au maximum 30 Mo.");
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new PdfOrganizeError("Le fichier sélectionné n'est pas un PDF valide.");
  }
  let source: PDFDocument;
  try {
    source = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new PdfOrganizeError("Le PDF est endommagé, illisible ou protégé par mot de passe.");
  }
  const indices = validatePdfPageOrder(order, source.getPageCount());
  const output = await PDFDocument.create();
  const pages = await output.copyPages(source, indices);
  for (const page of pages) output.addPage(page);
  output.setTitle("Document organisé avec PACTORA");
  output.setProducer("PACTORA PDF Studio");
  return output.save({ useObjectStreams: true });
}
