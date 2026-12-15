import { describe, expect, it } from "vitest";
import { evaluateSignatureFinalization, type SignatureFinalizationInput } from "./signature-finalization";
import type { PdfPageGeometry, SignaturePlacement } from "./signature-placement";

const pages: PdfPageGeometry[] = [{ pageNumber: 1, width: 612, height: 792, rotation: 0 }];
const placements: SignaturePlacement[] = [{
  id: "placement-1",
  signerId: "signer-1",
  assetId: "asset-1",
  kind: "signature",
  pageNumber: 1,
  rect: { x: 0.1, y: 0.7, width: 0.3, height: 0.1 },
  rotationDegrees: 0,
  required: true,
}];
const validInput = (): SignatureFinalizationInput => ({
  documentSha256: "a".repeat(64),
  pages,
  placements,
  assets: [{ id: "asset-1", status: "ready" }],
  signers: [{
    id: "signer-1",
    status: "signed",
    signedAt: "2026-12-15T12:00:00.000Z",
    consentedAt: "2026-12-15T11:59:00.000Z",
    consentVersion: "pactora-sign-consent-v1",
    typedSignatureName: "Aminata Ouédraogo",
  }],
});

describe("signature PDF finalization readiness", () => {
  it("accepts a complete and internally consistent signing dossier", () => {
    expect(evaluateSignatureFinalization(validInput())).toEqual({
      ready: true,
      issueCount: 0,
      issues: [],
    });
  });

  it("blocks finalization when the source digest is missing or malformed", () => {
    const result = evaluateSignatureFinalization({ ...validInput(), documentSha256: "not-a-digest" });
    expect(result.ready).toBe(false);
    expect(result.issues.map((issue) => issue.code)).toContain("invalid_document_digest");
  });

  it("requires at least one signer, page and placement", () => {
    const result = evaluateSignatureFinalization({
      ...validInput(), signers: [], pages: [], placements: [],
    });
    expect(result.issues.map((issue) => issue.code)).toEqual(
      expect.arrayContaining(["no_signers", "no_pages", "no_placements"]),
    );
  });

  it("blocks pending, declined and expired signers", () => {
    for (const status of ["pending", "declined", "expired"] as const) {
      const input = validInput();
      input.signers = [{ ...input.signers[0], status }];
      expect(evaluateSignatureFinalization(input).issues.map((issue) => issue.code))
        .toContain("signer_not_signed");
    }
  });

  it("requires timestamped consent, the expected consent version and a typed name", () => {
    const input = validInput();
    input.signers = [{
      ...input.signers[0],
      signedAt: null,
      consentedAt: null,
      consentVersion: "old-consent",
      typedSignatureName: " ",
    }];
    const codes = evaluateSignatureFinalization(input).issues.map((issue) => issue.code);
    expect(codes).toEqual(expect.arrayContaining([
      "signer_missing_signature_time",
      "signer_missing_consent",
      "signer_missing_consent_version",
      "signer_missing_typed_name",
    ]));
  });

  it("blocks placements that reference unknown signers or assets", () => {
    const input = validInput();
    input.placements = [{
      ...input.placements[0], signerId: "other-signer", assetId: "missing-asset",
    }];
    const codes = evaluateSignatureFinalization(input).issues.map((issue) => issue.code);
    expect(codes).toContain("unknown_signer");
    expect(codes).toContain("missing_asset");
  });

  it("blocks pending, failed and archived visual assets", () => {
    for (const status of ["upload_pending", "failed", "archived"] as const) {
      const input = validInput();
      input.assets = [{ id: "asset-1", status }];
      expect(evaluateSignatureFinalization(input).issues.map((issue) => issue.code))
        .toContain("asset_not_ready");
    }
  });

  it("blocks duplicate signer and asset identifiers", () => {
    const input = validInput();
    input.signers = [...input.signers, { ...input.signers[0] }];
    input.assets = [...input.assets, { ...input.assets[0] }];
    const codes = evaluateSignatureFinalization(input).issues.map((issue) => issue.code);
    expect(codes).toContain("duplicate_signer");
    expect(codes).toContain("duplicate_asset");
  });

  it("blocks invalid geometry before a PDF can be finalized", () => {
    const input = validInput();
    input.placements = [{
      ...input.placements[0],
      rect: { x: 0.9, y: 0.9, width: 0.3, height: 0.3 },
    }];
    expect(evaluateSignatureFinalization(input).issues.map((issue) => issue.code))
      .toContain("invalid_placement_document");
  });
});
