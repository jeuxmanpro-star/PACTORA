import { PDFDocument, rgb } from "pdf-lib";

export type PdfMarkupKind = "highlight" | "underline" | "strikeout";
export type PdfMarkupColor = "yellow" | "blue" | "green" | "pink";

export interface PdfMarkup {
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  kind: PdfMarkupKind;
  color?: PdfMarkupColor;
}

export class PdfMarkupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfMarkupError";
  }
}

const COLORS: Record<PdfMarkupColor, ReturnType<typeof rgb>> = {
  yellow: rgb(1, 0.86, 0.2),
  blue: rgb(0.25, 0.62, 0.98),
  green: rgb(0.28, 0.78, 0.48),
  pink: rgb(0.96, 0.42, 0.62),
};

export async function applyPdfMarkups(bytes: Uint8Array, markups: PdfMarkup[]): Promise<Uint8Array> {
  if (bytes.byteLength < 8 || bytes.byteLength > 30 * 1024 * 1024
    || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new PdfMarkupError("Fichier PDF invalide ou supérieur à 30 Mo.");
  }
  if (!Array.isArray(markups) || markups.length < 1 || markups.length > 2000) {
    throw new PdfMarkupError("Sélectionnez entre 1 et 2 000 annotations.");
  }

  let document: PDFDocument;
  try {
    document = await PDFDocument.load(bytes, { updateMetadata: false });
  } catch {
    throw new PdfMarkupError("Le PDF est illisible ou protégé par mot de passe.");
  }
  const pages = document.getPages();
  if (pages.length < 1 || pages.length > 500) {
    throw new PdfMarkupError("Le document doit contenir entre 1 et 500 pages.");
  }

  for (const markup of markups) {
    if (!Number.isInteger(markup.pageNumber) || markup.pageNumber < 1 || markup.pageNumber > pages.length
      || ![markup.x, markup.y, markup.width, markup.height].every(Number.isFinite)
      || markup.x < 0 || markup.y < 0 || markup.width <= 0 || markup.height <= 0
      || !["highlight", "underline", "strikeout"].includes(markup.kind)) {
      throw new PdfMarkupError("Une annotation contient des coordonnées ou un type invalide.");
    }
    const page = pages[markup.pageNumber - 1];
    const { width, height } = page.getSize();
    if (markup.x + markup.width > width + 1 || markup.y + markup.height > height + 1) {
      throw new PdfMarkupError("Une annotation dépasse les limites de sa page.");
    }
    const color = COLORS[markup.color ?? "yellow"];
    if (markup.kind === "highlight") {
      page.drawRectangle({
        x: markup.x,
        y: markup.y,
        width: markup.width,
        height: markup.height,
        color,
        opacity: 0.34,
        borderWidth: 0,
      });
    } else {
      const lineY = markup.kind === "underline"
        ? markup.y + Math.max(1, markup.height * 0.06)
        : markup.y + markup.height * 0.52;
      page.drawLine({
        start: { x: markup.x, y: lineY },
        end: { x: markup.x + markup.width, y: lineY },
        thickness: Math.max(0.8, markup.height * 0.055),
        color: markup.kind === "underline" ? rgb(0.12, 0.2, 0.36) : rgb(0.72, 0.18, 0.2),
      });
    }
  }

  document.setProducer("PACTORA PDF Studio");
  return document.save({ useObjectStreams: true });
}
