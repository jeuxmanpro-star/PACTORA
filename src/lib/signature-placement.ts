export type PdfPageRotation = 0 | 90 | 180 | 270;
export type SignaturePlacementKind = "signature" | "stamp";

export interface PdfPageGeometry {
  pageNumber: number;
  width: number;
  height: number;
  rotation: PdfPageRotation;
}

export interface NormalizedPlacementRect {
  /** Left edge, relative to the displayed page width (0..1). */
  x: number;
  /** Top edge, relative to the displayed page height (0..1). */
  y: number;
  width: number;
  height: number;
}

export interface SignaturePlacement {
  id: string;
  signerId: string;
  assetId: string;
  kind: SignaturePlacementKind;
  pageNumber: number;
  rect: NormalizedPlacementRect;
  /** Clockwise rotation of the placed graphic, independent of page rotation. */
  rotationDegrees: number;
  required: boolean;
}

export interface PdfPointRect {
  /** PDF user-space coordinates: origin at the bottom-left of the unrotated page. */
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SignaturePlacementDocument {
  schema: "pactora-sign-placement-v1";
  placements: SignaturePlacement[];
}

const EPSILON = 1e-9;

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function assertNonEmpty(value: string, field: string): void {
  if (typeof value !== "string" || !value.trim()) {
    throw new Error(`Placement ${field} is required.`);
  }
}

export function getDisplayedPageSize(page: PdfPageGeometry): { width: number; height: number } {
  assertPageGeometry(page);
  return page.rotation === 90 || page.rotation === 270
    ? { width: page.height, height: page.width }
    : { width: page.width, height: page.height };
}

export function assertPageGeometry(page: PdfPageGeometry): void {
  if (!Number.isInteger(page.pageNumber) || page.pageNumber < 1) {
    throw new Error("PDF page number must be a positive integer.");
  }
  if (!finitePositive(page.width) || !finitePositive(page.height)) {
    throw new Error("PDF page dimensions must be finite positive numbers.");
  }
  if (![0, 90, 180, 270].includes(page.rotation)) {
    throw new Error("PDF page rotation must be 0, 90, 180 or 270 degrees.");
  }
}

export function assertSignaturePlacement(
  placement: SignaturePlacement,
  pages: readonly PdfPageGeometry[],
): void {
  assertNonEmpty(placement.id, "id");
  assertNonEmpty(placement.signerId, "signerId");
  assertNonEmpty(placement.assetId, "assetId");
  if (placement.kind !== "signature" && placement.kind !== "stamp") {
    throw new Error("Placement kind must be signature or stamp.");
  }
  if (!Number.isInteger(placement.pageNumber) || placement.pageNumber < 1) {
    throw new Error("Placement page number must be a positive integer.");
  }
  if (!Number.isInteger(placement.rotationDegrees)
    || placement.rotationDegrees < 0
    || placement.rotationDegrees > 359) {
    throw new Error("Graphic rotation must be an integer between 0 and 359 degrees.");
  }
  if (typeof placement.required !== "boolean") {
    throw new Error("Placement required flag must be boolean.");
  }

  const page = pages.find((candidate) => candidate.pageNumber === placement.pageNumber);
  if (!page) throw new Error("Placement references a page that does not exist.");
  const { x, y, width, height } = placement.rect;
  if (![x, y, width, height].every(Number.isFinite) || width <= 0 || height <= 0) {
    throw new Error("Placement rectangle must contain finite coordinates and positive dimensions.");
  }
  if (x < -EPSILON || y < -EPSILON
    || x + width > 1 + EPSILON || y + height > 1 + EPSILON) {
    throw new Error("Placement rectangle must stay entirely inside its displayed page.");
  }
}

/**
 * Converts a top-left normalized rectangle on the visibly rotated page into
 * bottom-left PDF user-space coordinates on the original, unrotated page.
 * The graphic's own rotation remains a separate placement property.
 */
export function toPdfPointRect(
  placement: SignaturePlacement,
  page: PdfPageGeometry,
): PdfPointRect {
  assertPageGeometry(page);
  if (placement.pageNumber !== page.pageNumber) {
    throw new Error("Placement and PDF page numbers do not match.");
  }
  const { x, y, width, height } = placement.rect;
  if (![x, y, width, height].every(Number.isFinite)
    || x < -EPSILON || y < -EPSILON || width <= 0 || height <= 0
    || x + width > 1 + EPSILON || y + height > 1 + EPSILON) {
    throw new Error("Placement rectangle is invalid or outside the displayed page.");
  }

  const displayed = getDisplayedPageSize(page);
  const left = x * displayed.width;
  const top = y * displayed.height;
  const boxWidth = width * displayed.width;
  const boxHeight = height * displayed.height;

  switch (page.rotation) {
    case 0:
      return {
        x: left,
        y: page.height - top - boxHeight,
        width: boxWidth,
        height: boxHeight,
      };
    case 90:
      return {
        x: top,
        y: left,
        width: boxHeight,
        height: boxWidth,
      };
    case 180:
      return {
        x: page.width - left - boxWidth,
        y: top,
        width: boxWidth,
        height: boxHeight,
      };
    case 270:
      return {
        x: page.width - top - boxHeight,
        y: page.height - left - boxWidth,
        width: boxHeight,
        height: boxWidth,
      };
  }
}

export function createPlacementDocument(
  placements: readonly SignaturePlacement[],
  pages: readonly PdfPageGeometry[],
): SignaturePlacementDocument {
  const pageNumbers = new Set<number>();
  for (const page of pages) {
    assertPageGeometry(page);
    if (pageNumbers.has(page.pageNumber)) throw new Error("PDF page numbers must be unique.");
    pageNumbers.add(page.pageNumber);
  }

  const placementIds = new Set<string>();
  for (const placement of placements) {
    assertSignaturePlacement(placement, pages);
    if (placementIds.has(placement.id)) throw new Error("Placement identifiers must be unique.");
    placementIds.add(placement.id);
  }

  const ordered = [...placements].sort((a, b) =>
    a.pageNumber - b.pageNumber
    || a.rect.y - b.rect.y
    || a.rect.x - b.rect.x
    || a.id.localeCompare(b.id),
  );
  return {
    schema: "pactora-sign-placement-v1",
    placements: ordered.map((placement) => ({
      id: placement.id,
      signerId: placement.signerId,
      assetId: placement.assetId,
      kind: placement.kind,
      pageNumber: placement.pageNumber,
      rect: {
        x: placement.rect.x,
        y: placement.rect.y,
        width: placement.rect.width,
        height: placement.rect.height,
      },
      rotationDegrees: placement.rotationDegrees,
      required: placement.required,
    })),
  };
}

export function serializePlacementDocument(
  placements: readonly SignaturePlacement[],
  pages: readonly PdfPageGeometry[],
): string {
  return JSON.stringify(createPlacementDocument(placements, pages));
}


export type SignatureParticipantStatus = "pending" | "viewed" | "signed" | "declined";

export interface SignatureParticipantState {
  signerId: string;
  status: SignatureParticipantStatus;
}

export interface PdfFinalizationBlocker {
  code:
    | "no_signers"
    | "duplicate_signer"
    | "unknown_placement_signer"
    | "missing_required_signature"
    | "signer_not_signed"
    | "invalid_placement";
  signerId?: string;
  placementId?: string;
}

/**
 * Returns deterministic blockers before a signed PDF can be finalized.
 * This is a workflow gate, not cryptographic signature validation.
 */
export function getPdfFinalizationBlockers(
  placements: readonly SignaturePlacement[],
  pages: readonly PdfPageGeometry[],
  signers: readonly SignatureParticipantState[],
): PdfFinalizationBlocker[] {
  if (signers.length === 0) return [{ code: "no_signers" }];

  const blockers: PdfFinalizationBlocker[] = [];
  const signerIds = new Set<string>();

  for (const signer of signers) {
    if (!signer.signerId.trim() || signerIds.has(signer.signerId)) {
      blockers.push({ code: "duplicate_signer", signerId: signer.signerId });
    }
    signerIds.add(signer.signerId);
  }

  for (const placement of placements) {
    if (!signerIds.has(placement.signerId)) {
      blockers.push({
        code: "unknown_placement_signer",
        signerId: placement.signerId,
        placementId: placement.id,
      });
    }
  }

  for (const signer of signers) {
    const signerPlacements = placements.filter((placement) => placement.signerId === signer.signerId);
    const hasRequiredSignature = signerPlacements.some(
      (placement) => placement.kind === "signature" && placement.required,
    );

    if (!hasRequiredSignature) {
      blockers.push({ code: "missing_required_signature", signerId: signer.signerId });
    }
    if (signer.status !== "signed") {
      blockers.push({ code: "signer_not_signed", signerId: signer.signerId });
    }
  }

  // Validate geometry only when all references can be meaningfully evaluated.
  for (const placement of placements) {
    if (signerIds.has(placement.signerId)) {
      try {
        assertSignaturePlacement(placement, pages);
      } catch {
        blockers.push({ code: "invalid_placement", signerId: placement.signerId, placementId: placement.id });
      }
    }
  }

  return blockers;
}
