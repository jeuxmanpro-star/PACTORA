import { createHash } from "node:crypto";
import { PDFDocument } from "pdf-lib";
import { describe, expect, it } from "vitest";
import {
  PdfFinalizationError,
  renderFinalSignedPdf,
  type SignatureRenderInput,
} from "./signature-pdf-renderer";
import type { PdfPageGeometry, SignaturePlacement } from "./signature-placement";

const png = new Uint8Array(Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADUlEQVR4nGP4z8AAAAMBAQDJ/pLvAAAAAElFTkSuQmCC",
  "base64",
));

const digest = (bytes: Uint8Array) => createHash("sha256").update(bytes).digest("hex");

const page: PdfPageGeometry = {
  pageNumber: 1,
  width: 600,
  height: 800,
  rotation: 0,
};

const placement: SignaturePlacement = {
  id: "placement-1",
  signerId: "signer-1",
  assetId: "asset-1",
  kind: "signature",
  pageNumber: 1,
  rect: { x: 0.1, y: 0.2, width: 0.3, height: 0.1 },
  rotationDegrees: 0,
  required: true,
};

async function createSourcePdf(): Promise<Uint8Array> {
  const source = await PDFDocument.create();
  source.addPage([600, 800]);
  return source.save();
}

async function validInput(): Promise<SignatureRenderInput> {
  const sourcePdf = await createSourcePdf();
  return {
    sourcePdf,
    expectedSourceSha256: digest(sourcePdf),
    requestId: "request-123",
    documentTitle: "Contrat de prestation",
    placements: [placement],
    pages: [page],
    signers: [{
      signerId: "signer-1",
      status: "signed",
      displayName: "Awa Traoré",
      consentedAt: "2026-12-15T10:00:00.000Z",
      consentVersion: "pactora-sign-consent-v1",
      signedAt: "2026-12-15T10:02:00.000Z",
      typedSignatureName: "Awa Traoré",
    }],
    assets: [{ assetId: "asset-1", bytes: png, sha256: digest(png) }],
    auditEvents: [{ type: "signature.signed", occurred_at: "2026-12-15T10:02:00.000Z" }],
    generatedAt: new Date("2026-12-15T10:05:00.000Z"),
  };
}

describe("Pactora final signed PDF renderer", () => {
  it("renders the source, places a verified PNG and embeds an evidence dossier", async () => {
    const input = await validInput();
    const result = await renderFinalSignedPdf(input);
    expect(result.sourceSha256).toBe(input.expectedSourceSha256);
    expect(result.finalPdfSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.evidenceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(result.pageCount).toBe(1);
    expect(result.placedGraphicCount).toBe(1);
    expect(result.evidenceAttachmentName).toContain("pactora-signature-evidence-");

    const rendered = await PDFDocument.load(result.pdfBytes);
    expect(rendered.getPageCount()).toBe(1);
    expect(rendered.getSubject()).toContain("dossier de preuve");
    expect(Buffer.from(result.pdfBytes).toString("latin1")).toContain(result.evidenceAttachmentName);
  });

  it("refuses a source PDF whose bytes no longer match the approved version", async () => {
    const input = await validInput();
    input.sourcePdf = new Uint8Array([...input.sourcePdf, 0]);
    await expect(renderFinalSignedPdf(input)).rejects.toMatchObject({
      code: "source_checksum_mismatch",
    });
  });

  it("refuses incomplete consent or signature evidence", async () => {
    const input = await validInput();
    const incomplete = { ...input, signers: input.signers.map((signer) => ({ ...signer, consentVersion: null })) };
    await expect(renderFinalSignedPdf(incomplete)).rejects.toMatchObject({
      code: "signer_evidence_incomplete",
    });
  });

  it("refuses assets missing from the private-library payload", async () => {
    const input = await validInput();
    input.assets = [];
    await expect(renderFinalSignedPdf(input)).rejects.toMatchObject({
      code: "asset_missing",
    });
  });

  it("refuses a PNG whose bytes differ from its registered checksum", async () => {
    const input = await validInput();
    const tampered = { ...input, assets: input.assets.map((asset) => ({ ...asset, bytes: new Uint8Array([...png, 1]) })) };
    await expect(renderFinalSignedPdf(tampered)).rejects.toMatchObject({
      code: "asset_checksum_mismatch",
    });
  });

  it("refuses page geometry that differs from the actual PDF", async () => {
    const input = await validInput();
    input.pages = [{ ...page, width: 601 }];
    await expect(renderFinalSignedPdf(input)).rejects.toMatchObject({
      code: "page_geometry_mismatch",
    });
  });

  it("refuses unsigned signers before attempting to create a PDF", async () => {
    const input = await validInput();
    const unsigned = { ...input, signers: input.signers.map((signer) => ({ ...signer, status: "pending" as const })) };
    await expect(renderFinalSignedPdf(unsigned)).rejects.toBeInstanceOf(PdfFinalizationError);
    await expect(renderFinalSignedPdf(unsigned)).rejects.toMatchObject({
      code: "readiness_blocked",
    });
  });

  it("refuses duplicate assets rather than silently selecting one", async () => {
    const input = await validInput();
    input.assets = [...input.assets, { ...input.assets[0] }];
    await expect(renderFinalSignedPdf(input)).rejects.toMatchObject({
      code: "duplicate_asset",
    });
  });
  it("refuses assets that are not attached to any placement", async () => {
    const input = await validInput();
    const withUnusedAsset = {
      ...input,
      assets: [...input.assets, { assetId: "unused-asset", bytes: png, sha256: digest(png) }],
    };
    await expect(renderFinalSignedPdf(withUnusedAsset)).rejects.toMatchObject({
      code: "unreferenced_asset",
    });
  });

  it("refuses duplicate placement identifiers before drawing", async () => {
    const input = await validInput();
    input.placements = [placement, { ...placement, pageNumber: 1 }];
    await expect(renderFinalSignedPdf(input)).rejects.toMatchObject({
      code: "readiness_blocked",
    });
  });

});
