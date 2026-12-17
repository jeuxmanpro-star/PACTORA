import { createHash } from "node:crypto";
import { degrees, PDFDocument, type PDFImage } from "pdf-lib";

export interface StampPdfPlacement {
  stampPng: Uint8Array;
  pageNumber: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation?: number;
}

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

export interface StampPdfBatchInput {
  sourcePdf: Uint8Array;
  expectedSourceSha256: string;
  placements: StampPdfPlacement[];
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

export interface PdfStampRectangle {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * Converts top-left normalized coordinates from the visible PDF page into
 * the unrotated PDF page coordinate system used by pdf-lib.
 */
export function mapDisplayedPlacementToPdfRect(
  pageWidth: number,
  pageHeight: number,
  rotation: number,
  placement: { x: number; y: number; width: number; height: number },
): PdfStampRectangle {
  const normalizedRotation = ((rotation % 360) + 360) % 360;
  if (
    ![90, 180, 270, 0].includes(normalizedRotation)
    || ![pageWidth, pageHeight, placement.x, placement.y, placement.width, placement.height].every(Number.isFinite)
    || pageWidth <= 0 || pageHeight <= 0
    || placement.x < 0 || placement.y < 0
    || placement.width <= 0 || placement.height <= 0
    || placement.x + placement.width > 1
    || placement.y + placement.height > 1
  ) {
    throw new StampPdfError("Le placement du cachet est invalide ou dépasse la page.", "invalid_geometry");
  }

  const displayedWidth = normalizedRotation === 90 || normalizedRotation === 270 ? pageHeight : pageWidth;
  const displayedHeight = normalizedRotation === 90 || normalizedRotation === 270 ? pageWidth : pageHeight;
  const left = placement.x * displayedWidth;
  const top = placement.y * displayedHeight;
  const boxWidth = placement.width * displayedWidth;
  const boxHeight = placement.height * displayedHeight;

  switch (normalizedRotation) {
    case 0:
      return { x: left, y: pageHeight - top - boxHeight, width: boxWidth, height: boxHeight };
    case 90:
      return { x: top, y: left, width: boxHeight, height: boxWidth };
    case 180:
      return { x: pageWidth - left - boxWidth, y: top, width: boxWidth, height: boxHeight };
    default:
      return {
        x: pageWidth - top - boxHeight,
        y: pageHeight - left - boxWidth,
        width: boxHeight,
        height: boxWidth,
      };
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Adds a PNG stamp to a PDF without mutating the source bytes.
 * Coordinates are normalized against the visually displayed page, from its top-left.
 */
function validatePlacement(placement: StampPdfPlacement, pageCount: number) {
  const rotation = placement.rotation ?? 0;
  if (
    !Number.isInteger(placement.pageNumber) || placement.pageNumber < 1 || placement.pageNumber > pageCount
    || ![placement.x, placement.y, placement.width, placement.height, rotation].every(Number.isFinite)
    || placement.x < 0 || placement.y < 0 || placement.width <= 0 || placement.height <= 0
    || placement.width > 1 || placement.height > 1
    || placement.x + placement.width > 1 || placement.y + placement.height > 1
    || !Number.isInteger(rotation) || rotation < 0 || rotation > 359
  ) {
    throw new StampPdfError("Le placement du cachet est invalide ou dépasse la page.", "invalid_geometry");
  }
}

export async function applyStampsToPdf(input: StampPdfBatchInput): Promise<StampPdfResult> {
  if (!/^[a-f0-9]{64}$/.test(input.expectedSourceSha256)) {
    throw new StampPdfError("L’empreinte SHA-256 du document source est invalide.", "invalid_checksum");
  }
  const sourceSha256 = sha256(input.sourcePdf);
  if (sourceSha256 !== input.expectedSourceSha256) {
    throw new StampPdfError("La version source a changé depuis sa sélection.", "source_checksum_mismatch");
  }
  if (!Array.isArray(input.placements) || input.placements.length < 1 || input.placements.length > 30) {
    throw new StampPdfError("Ajoutez entre 1 et 30 cachets pour traiter le PDF.", "invalid_geometry");
  }

  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(input.sourcePdf, { updateMetadata: false });
  } catch {
    throw new StampPdfError("Le fichier source n’est pas un PDF lisible.", "invalid_pdf");
  }
  const pages = pdf.getPages();
  const embedded = new Map<string, PDFImage>();

  for (const placement of input.placements) {
    validatePlacement(placement, pages.length);
    const page = pages[placement.pageNumber - 1];
    if (!page) throw new StampPdfError("La page choisie est introuvable.", "page_not_found");

    const stampDigest = sha256(placement.stampPng);
    let image = embedded.get(stampDigest);
    if (!image) {
      try {
        image = await pdf.embedPng(placement.stampPng);
      } catch {
        throw new StampPdfError("Un cachet enregistré n’est pas un PNG valide.", "invalid_stamp");
      }
      embedded.set(stampDigest, image);
    }

    const size = page.getSize();
    const pageRotation = ((page.getRotation().angle % 360) + 360) % 360;
    if (![0, 90, 180, 270].includes(pageRotation)) {
      throw new StampPdfError("La rotation de cette page PDF n’est pas prise en charge.", "invalid_geometry");
    }
    const rect = mapDisplayedPlacementToPdfRect(size.width, size.height, pageRotation, placement);
    const stampRotation = placement.rotation ?? 0;
    const radians = stampRotation * Math.PI / 180;
    const cosine = Math.abs(Math.cos(radians));
    const sine = Math.abs(Math.sin(radians));
    const scale = Math.min(
      rect.width / (image.width * cosine + image.height * sine),
      rect.height / (image.width * sine + image.height * cosine),
    );
    const drawWidth = image.width * scale;
    const drawHeight = image.height * scale;
    page.drawImage(image, {
      x: rect.x + (rect.width - drawWidth) / 2,
      y: rect.y + (rect.height - drawHeight) / 2,
      width: drawWidth,
      height: drawHeight,
      rotate: degrees(-stampRotation),
    });
  }

  const generatedAt = input.generatedAt ?? new Date();
  pdf.setModificationDate(generatedAt);
  pdf.setProducer("PACTORA Stamp Studio / pdf-lib");
  pdf.setSubject("Document avec cachets graphiques ajoutés par Pactora Stamp Studio");
  const pdfBytes = await pdf.save({ useObjectStreams: false });
  return {
    pdfBytes,
    sourceSha256,
    finalPdfSha256: sha256(pdfBytes),
    pageCount: pages.length,
  };
}

export async function applyStampToPdf(input: StampPdfInput): Promise<StampPdfResult> {
  return applyStampsToPdf({
    sourcePdf: input.sourcePdf,
    expectedSourceSha256: input.expectedSourceSha256,
    generatedAt: input.generatedAt,
    placements: [{
      stampPng: input.stampPng,
      pageNumber: input.pageNumber,
      x: input.x,
      y: input.y,
      width: input.width,
      height: input.height,
    }],
  });
}
