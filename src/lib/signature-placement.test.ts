import { describe, expect, it } from "vitest";
import {
  assertSignaturePlacement,
  createPlacementDocument,
  getDisplayedPageSize,
  getPdfFinalizationBlockers,
  serializePlacementDocument,
  toPdfPointRect,
  type PdfPageGeometry,
  type SignaturePlacement,
} from "./signature-placement";

const page = (rotation: PdfPageGeometry["rotation"] = 0): PdfPageGeometry => ({
  pageNumber: 1,
  width: 600,
  height: 800,
  rotation,
});

const placement = (overrides: Partial<SignaturePlacement> = {}): SignaturePlacement => ({
  id: "placement-1",
  signerId: "signer-1",
  assetId: "asset-1",
  kind: "signature",
  pageNumber: 1,
  rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 },
  rotationDegrees: 0,
  required: true,
  ...overrides,
});

describe("PDF signature placement geometry", () => {
  it("uses the visible page dimensions for rotated pages", () => {
    expect(getDisplayedPageSize(page(0))).toEqual({ width: 600, height: 800 });
    expect(getDisplayedPageSize(page(90))).toEqual({ width: 800, height: 600 });
    expect(getDisplayedPageSize(page(270))).toEqual({ width: 800, height: 600 });
  });

  it("converts top-left normalized coordinates to PDF bottom-left coordinates", () => {
    expect(toPdfPointRect(placement(), page(0))).toEqual({
      x: 60, y: 560, width: 180, height: 80,
    });
  });

  it("maps all four page rotations into the original unrotated PDF page", () => {
    const box = { x: 0.1, y: 0.2, width: 0.3, height: 0.1 };
    expect(toPdfPointRect(placement({ rect: box }), page(0))).toEqual({
      x: 60, y: 560, width: 180, height: 80,
    });
    expect(toPdfPointRect(placement({ rect: box }), page(90))).toEqual({
      x: 120, y: 80, width: 60, height: 240,
    });
    expect(toPdfPointRect(placement({ rect: box }), page(180))).toEqual({
      x: 360, y: 160, width: 180, height: 80,
    });
    expect(toPdfPointRect(placement({ rect: box }), page(270))).toEqual({
      x: 420, y: 480, width: 60, height: 240,
    });
  });

  it("rejects placements outside the page and references to missing pages", () => {
    expect(() => assertSignaturePlacement(
      placement({ rect: { x: 0.8, y: 0.8, width: 0.3, height: 0.3 } }),
      [page()],
    )).toThrow(/inside its displayed page/);
    expect(() => assertSignaturePlacement(placement({ pageNumber: 2 }), [page()]))
      .toThrow(/does not exist/);
  });

  it("rejects malformed dimensions, page rotations and graphic rotations", () => {
    expect(() => getDisplayedPageSize({ ...page(), width: Number.NaN })).toThrow();
    expect(() => getDisplayedPageSize({ ...page(), rotation: 45 as PdfPageGeometry["rotation"] })).toThrow();
    expect(() => assertSignaturePlacement(placement({ rotationDegrees: 360 }), [page()])).toThrow();
    expect(() => assertSignaturePlacement(
      placement({ rect: { x: 0, y: 0, width: 0, height: 0.2 } }), [page()],
    )).toThrow();
  });

  it("serializes deterministically in page and reading order", () => {
    const second = placement({ id: "placement-2", rect: { x: 0.6, y: 0.2, width: 0.2, height: 0.1 } });
    const first = placement({ id: "placement-1", rect: { x: 0.1, y: 0.2, width: 0.2, height: 0.1 } });
    const expected = serializePlacementDocument([second, first], [page()]);
    expect(serializePlacementDocument([first, second], [page()])).toBe(expected);
    expect(createPlacementDocument([second, first], [page()]).schema).toBe("pactora-sign-placement-v1");
  });

  it("rejects duplicate page and placement identifiers", () => {
    expect(() => createPlacementDocument([], [page(), page()])).toThrow(/page numbers must be unique/);
    expect(() => createPlacementDocument([placement(), placement()], [page()])).toThrow(/identifiers must be unique/);
  });
});


describe("PDF finalization readiness gate", () => {
  const signed = [{ signerId: "signer-1", status: "signed" as const }];
  const requiredSignature = [placement()];

  it("allows finalization only when every signer has a required signature field and is signed", () => {
    expect(getPdfFinalizationBlockers(requiredSignature, [page()], signed)).toEqual([]);
  });

  it("blocks an empty signer list", () => {
    expect(getPdfFinalizationBlockers([], [page()], [])).toEqual([{ code: "no_signers" }]);
  });

  it("blocks unsigned signers and missing required signature fields independently", () => {
    expect(getPdfFinalizationBlockers([], [page()], [
      { signerId: "signer-1", status: "pending" },
    ])).toEqual([
      { code: "missing_required_signature", signerId: "signer-1" },
      { code: "signer_not_signed", signerId: "signer-1" },
    ]);
  });

  it("blocks placements assigned to unknown signers", () => {
    expect(getPdfFinalizationBlockers(
      [placement({ signerId: "outsider" })],
      [page()],
      signed,
    )).toContainEqual({
      code: "unknown_placement_signer",
      signerId: "outsider",
      placementId: "placement-1",
    });
  });

  it("blocks duplicate signer identities", () => {
    expect(getPdfFinalizationBlockers(requiredSignature, [page()], [
      ...signed,
      { signerId: "signer-1", status: "signed" },
    ])).toContainEqual({ code: "duplicate_signer", signerId: "signer-1" });
  });

  it("blocks invalid geometry before PDF finalization", () => {
    expect(getPdfFinalizationBlockers(
      [placement({ rect: { x: 0.9, y: 0.9, width: 0.3, height: 0.3 } })],
      [page()],
      signed,
    )).toContainEqual({
      code: "invalid_placement",
      signerId: "signer-1",
      placementId: "placement-1",
    });
  });

  it("requires a signature mark, not only a stamp, for each signer", () => {
    expect(getPdfFinalizationBlockers(
      [placement({ kind: "stamp" })],
      [page()],
      signed,
    )).toContainEqual({ code: "missing_required_signature", signerId: "signer-1" });
  });
});
