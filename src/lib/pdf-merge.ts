import { PDFDocument } from "pdf-lib";

export const PDF_MERGE_MAX_FILES = 10;
export const PDF_MERGE_MAX_TOTAL_BYTES = 30 * 1024 * 1024;
export const PDF_MERGE_MAX_PAGES = 500;

export class PdfMergeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfMergeError";
  }
}

export async function mergePdfDocuments(inputs: Uint8Array[]): Promise<Uint8Array> {
  if (inputs.length < 2 || inputs.length > PDF_MERGE_MAX_FILES) {
    throw new PdfMergeError("Sélectionnez entre 2 et 10 fichiers PDF.");
  }
  const totalBytes = inputs.reduce((sum, input) => sum + input.byteLength, 0);
  if (totalBytes > PDF_MERGE_MAX_TOTAL_BYTES) {
    throw new PdfMergeError("La taille totale des PDF dépasse 30 Mo.");
  }
  const output = await PDFDocument.create();
  let pageCount = 0;
  for (const bytes of inputs) {
    if (bytes.byteLength < 8 || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
      throw new PdfMergeError("Un fichier sélectionné n'est pas un PDF valide.");
    }
    let source: PDFDocument;
    try {
      source = await PDFDocument.load(bytes, { updateMetadata: false });
    } catch {
      throw new PdfMergeError("Un PDF est endommagé, illisible ou protégé par mot de passe.");
    }
    pageCount += source.getPageCount();
    if (pageCount > PDF_MERGE_MAX_PAGES) {
      throw new PdfMergeError("La fusion est limitée à 500 pages au total.");
    }
    const copiedPages = await output.copyPages(source, source.getPageIndices());
    for (const page of copiedPages) output.addPage(page);
  }
  if (pageCount === 0) throw new PdfMergeError("Les fichiers ne contiennent aucune page.");
  output.setTitle("Document fusionné avec PACTORA");
  output.setProducer("PACTORA PDF Studio");
  return output.save({ useObjectStreams: true });
}
