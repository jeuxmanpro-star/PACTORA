import { PDFDocument, StandardFonts, degrees, rgb } from "pdf-lib";

export type PdfNumberPosition = "bottom-center" | "bottom-right" | "bottom-left" | "top-center" | "top-right" | "top-left";

export class PdfDecorationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PdfDecorationError";
  }
}

function validatePdf(bytes: Uint8Array): void {
  if (bytes.byteLength < 8 || bytes.byteLength > 30 * 1024 * 1024
    || new TextDecoder().decode(bytes.subarray(0, 5)) !== "%PDF-") {
    throw new PdfDecorationError("Fichier PDF invalide ou supérieur à 30 Mo.");
  }
}

function validateText(text: string): void {
  if (!text.trim() || text.length > 160 || /[\u0000-\u0008\u000B\u000C\u000E-\u001F]/.test(text)) {
    throw new PdfDecorationError("Le texte doit contenir entre 1 et 160 caractères.");
  }
}

export interface PdfWatermarkOptions {
  text: string;
  opacity?: number;
  fontSize?: number;
  rotation?: number;
}

export async function addPdfWatermark(bytes: Uint8Array, options: PdfWatermarkOptions): Promise<Uint8Array> {
  validatePdf(bytes);
  validateText(options.text);
  const opacity = options.opacity ?? 0.22;
  const fontSize = options.fontSize ?? 48;
  const rotation = options.rotation ?? 45;
  if (!Number.isFinite(opacity) || opacity < 0.05 || opacity > 0.8
    || !Number.isFinite(fontSize) || fontSize < 8 || fontSize > 120
    || !Number.isFinite(rotation) || rotation < -90 || rotation > 90) {
    throw new PdfDecorationError("Paramètres de filigrane invalides.");
  }
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); }
  catch { throw new PdfDecorationError("Le PDF est illisible ou protégé par mot de passe."); }
  if (doc.getPageCount() < 1 || doc.getPageCount() > 500) {
    throw new PdfDecorationError("Le document doit contenir entre 1 et 500 pages.");
  }
  const font = await doc.embedFont(StandardFonts.HelveticaBold);
  for (const page of doc.getPages()) {
    const { width, height } = page.getSize();
    const textWidth = font.widthOfTextAtSize(options.text, fontSize);
    page.drawText(options.text, {
      x: Math.max(8, (width - textWidth) / 2),
      y: height / 2,
      size: fontSize,
      font,
      color: rgb(0.55, 0.55, 0.55),
      opacity,
      rotate: degrees(rotation),
    });
  }
  doc.setProducer("PACTORA PDF Studio");
  return doc.save({ useObjectStreams: true });
}

export interface PdfPageNumberOptions {
  position?: PdfNumberPosition;
  fontSize?: number;
  startAt?: number;
  marginX?: number;
  marginY?: number;
  format?: "fraction" | "page";
}

export async function addPdfPageNumbers(bytes: Uint8Array, options: PdfPageNumberOptions = {}): Promise<Uint8Array> {
  validatePdf(bytes);
  const fontSize = options.fontSize ?? 11;
  const startAt = options.startAt ?? 1;
  const marginX = options.marginX ?? 30;
  const marginY = options.marginY ?? 22;
  const position = options.position ?? "bottom-center";
  const format = options.format ?? "fraction";
  if (!Number.isFinite(fontSize) || fontSize < 6 || fontSize > 36
    || !Number.isInteger(startAt) || startAt < 1 || startAt > 10_000
    || !Number.isFinite(marginX) || marginX < 4 || marginX > 120
    || !Number.isFinite(marginY) || marginY < 4 || marginY > 120
    || !["bottom-center", "bottom-right", "bottom-left", "top-center", "top-right", "top-left"].includes(position)
    || !["fraction", "page"].includes(format)) {
    throw new PdfDecorationError("Paramètres de numérotation invalides.");
  }
  let doc: PDFDocument;
  try { doc = await PDFDocument.load(bytes, { updateMetadata: false }); }
  catch { throw new PdfDecorationError("Le PDF est illisible ou protégé par mot de passe."); }
  const pages = doc.getPages();
  if (pages.length < 1 || pages.length > 500) throw new PdfDecorationError("Le document doit contenir entre 1 et 500 pages.");
  const font = await doc.embedFont(StandardFonts.Helvetica);
  pages.forEach((page, index) => {
    const label = format === "page" ? String(index + startAt) : `${index + startAt} / ${pages.length}`;
    const textWidth = font.widthOfTextAtSize(label, fontSize);
    const { width, height } = page.getSize();
    let x = (width - textWidth) / 2;
    let y = marginY;
    if (position.endsWith("right")) x = width - textWidth - marginX;
    if (position.endsWith("left")) x = marginX;
    if (position.startsWith("top")) y = height - marginY - fontSize;
    page.drawText(label, { x: Math.max(2, x), y: Math.max(2, y), size: fontSize, font, color: rgb(0.12, 0.12, 0.12) });
  });
  doc.setProducer("PACTORA PDF Studio");
  return doc.save({ useObjectStreams: true });
}
