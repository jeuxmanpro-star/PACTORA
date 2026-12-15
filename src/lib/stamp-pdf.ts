import { createHash } from "node:crypto";
import { PDFDocument, type PDFImage } from "pdf-lib";

export interface StampPdfInput {
  sourcePdf: Uint8Array;
  expectedSourceSha256: string;
  stampPng: Uint8Array;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  generatedAt?: Date;
}

export interface StampPdfResult {
  pdfBytes: Uint8Array;
  sourceSha256: string;
  finalPdfSha256: string;
  pageCount: number;
}

export class StampPdfError extends Error {
  constructor(message: string, readonly code:
    | "invalid_checksum"
    | "source_checksum_mismatch"
    | "invalid_geometry"
    | "page_not_found"
    | "invalid_pdf"
    | "invalid_stamp"
  ) {
    super(message);
    this.name = "StampPdfError";
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Adds a PNG stamp to a PDF without mutating the source bytes.
 * Coordinates are normalized against the visually displayed page, from its top-left.
 */
export async function applyStampToPdf(input: StampPdfInput): Promise<StampPdfResult> {
  if (!/^[a-f0-9]{64}$/.test(input.expectedSourceSha256)) {
    throw new StampPdfError("L’empreinte SHA-256 du document source est invalide.", "invalid_checksum");
  }
  const sourceSha256 = sha256(input.sourcePdf);
  if (sourceSha256 !== input.expectedSourceSha256) {
    throw new StampPdfError("La version source a changé depuis sa sélection.", "source_checksum_mismatch");
  }
  if (
    !Number.isInteger(input.pageNumber) || input.pageNumber < 1
    || ![input.x, input.y, input.width, input.height].every(Number.isFinite)
    || input.x < 0 || input.y < 0 || input.width <= 0 || input.height <= 0
    || input.width > 1 || input.height > 1
    || input.x + input.width > 1 || input.y + input.height > 1
  ) {
    throw new StampPdfError("Le placement du cachet est invalide ou dépasse la page.", "invalid_geometry");
  }

  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(input.sourcePdf, { updateMetadata: false });
  } catch {
    throw new StampPdfError("Le fichier source n’est pas un PDF lisible.", "invalid_pdf");
  }

  const pages = pdf.getPages();
  if (input.pageNumber > pages.length) {
    throw new StampPdfError("La page choisie n’existe pas dans le document.", "page_not_found");
  }

  const page = pages[input.pageNumber - 1];
  if (!page) throw new StampPdfError("La page choisie est introuvable.", "page_not_found");

  let image: PDFImage;
  try {
    image = await pdf.embedPng(input.stampPng);
  } catch {
    throw new StampPdfError("Le cachet enregistré n’est pas un PNG valide.", "invalid_stamp");
  }

  const size = page.getSize();
  const rotation = ((page.getRotation().angle % 360) + 360) % 360;
  if (![0, 90, 180, 270].includes(rotation)) {
    throw new StampPdfError("La rotation de cette page PDF n’est pas prise en charge.", "invalid_geometry");
  }
  const displayedWidth = rotation === 90 || rotation === 270 ? size.height : size.width;
  const displayedHeight = rotation === 90 || rotation === 270 ? size.width : size.height;
  const left = input.x * displayedWidth;
  const top = input.y * displayedHeight;
  const boxWidth = input.width * displayedWidth;
  const boxHeight = input.height * displayedHeight;

  let rect: { x: number; y: number; width: number; height: number };
  switch (rotation) {
    case 0:
      rect = { x: left, y: size.height - top - boxHeight, width: boxWidth, height: boxHeight };
      break;
    case 90:
      rect = { x: top, y: left, width: boxHeight, height: boxWidth };
      break;
    case 180:
      rect = { x: size.width - left - boxWidth, y: top, width: boxWidth, height: boxHeight };
      break;
    default:
      rect = { x: size.width - top - boxHeight, y: size.height - left - boxWidth, width: boxHeight, height: boxWidth };
  }

  const scale = Math.min(rect.width / image.width, rect.height / image.height);
  const drawWidth = image.width * scale;
  const drawHeight = image.height * scale;
  page.drawImage(image, {
    x: rect.x + (rect.width - drawWidth) / 2,
    y: rect.y + (rect.height - drawHeight) / 2,
    width: drawWidth,
    height: drawHeight,
  });

  const generatedAt = input.generatedAt ?? new Date();
  pdf.setModificationDate(generatedAt);
  pdf.setProducer("PACTORA Stamp Studio / pdf-lib");
  pdf.setSubject("Document avec cachet graphique ajouté par Pactora Stamp Studio");
  const pdfBytes = await pdf.save({ useObjectStreams: false });
  return {
    pdfBytes,
    sourceSha256,
    finalPdfSha256: sha256(pdfBytes),
    pageCount: pages.length,
  };
}
