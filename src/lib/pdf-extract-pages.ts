import { PDFDocument } from "pdf-lib";

export const PDF_EXTRACT_MAX_BYTES = 30 * 1024 * 1024;
export const PDF_EXTRACT_MAX_PAGES = 500;

export class PdfExtractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfExtractError";
  }
}

export function parsePdfPageSelection(input: string, pageCount: number): number[] {
  if (!Number.isInteger(pageCount) || pageCount < 1 || pageCount > PDF_EXTRACT_MAX_PAGES) {
    throw new PdfExtractError("Le document doit contenir entre 1 et 500 pages.");
  }
  const value = input.trim();
  if (!value || value.length > 2_000) {
    throw new PdfExtractError("Indiquez les pages à extraire, par exemple 1-3,5,7.");
  }
  const selected = new Set<number>();
  for (const part of value.split(",")) {
    const token = part.trim();
    const match = /^(\d+)(?:\s*-\s*(\d+))?$/.exec(token);
    if (!match) throw new PdfExtractError("Format invalide. Utilisez par exemple 1-3,5,7.");
    const start = Number(match[1]);
    const end = match[2] === undefined ? start : Number(match[2]);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 1 || end < start || end > pageCount) {
      throw new PdfExtractError(`Les pages doivent être comprises entre 1 et ${pageCount}.`);
    }
    if (end - start > PDF_EXTRACT_MAX_PAGES) throw new PdfExtractError("Sélection trop importante.");
    for (let page = start; page <= end; page++) selected.add(page - 1);
    if (selected.size > PDF_EXTRACT_MAX_PAGES) throw new PdfExtractError("La sélection dépasse 500 pages.");
  }
  if (selected.size === 0) throw new PdfExtractError("Sélectionnez au moins une page.");
  return [...selected].sort((a, b) => a - b);
}

export async function extractPdfPages(bytes: Uint8Array, selection: string): Promise<Uint8Array> {
  if (bytes.byteLength < 8 || bytes.byteLength > PDF_EXTRACT_MAX_BYTES) {
    throw new PdfExtractError("Le PDF doit peser au maximum 30 Mo.");
  }
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new PdfExtractError("Le fichier sélectionné n'est pas un PDF valide.");
  }
  let source: PDFDocument;
  try {
    source = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new PdfExtractError("Le PDF est endommagé, illisible ou protégé par mot de passe.");
  }
  const indices = parsePdfPageSelection(selection, source.getPageCount());
  const output = await PDFDocument.create();
  const pages = await output.copyPages(source, indices);
  for (const page of pages) output.addPage(page);
  output.setTitle("Pages extraites avec PACTORA");
  output.setProducer("PACTORA PDF Studio");
  return output.save({ useObjectStreams: true });
}
