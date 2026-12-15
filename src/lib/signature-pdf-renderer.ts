import { createHash } from "node:crypto";
import { degrees, PDFDocument, type PDFImage } from "pdf-lib";
import {
  createPlacementDocument,
  getPdfFinalizationBlockers,
  toPdfPointRect,
  type PdfPageGeometry,
  type SignaturePlacement,
  type SignatureParticipantState,
} from "./signature-placement";

export interface SignatureRenderAsset {
  assetId: string;
  bytes: Uint8Array;
  /** SHA-256 stored with the private library asset. */
  sha256: string;
}

export interface SignatureRenderSigner extends SignatureParticipantState {
  displayName: string;
  consentedAt: string | null;
  consentVersion: string | null;
  signedAt: string | null;
  typedSignatureName: string | null;
}

export interface SignatureRenderInput {
  sourcePdf: Uint8Array;
  expectedSourceSha256: string;
  requestId: string;
  documentTitle: string;
  placements: readonly SignaturePlacement[];
  pages: readonly PdfPageGeometry[];
  signers: readonly SignatureRenderSigner[];
  assets: readonly SignatureRenderAsset[];
  /** Append-only events already loaded and authorized by the caller. */
  auditEvents: readonly Record<string, unknown>[];
  generatedAt?: Date;
}

export interface SignatureRenderResult {
  pdfBytes: Uint8Array;
  sourceSha256: string;
  finalPdfSha256: string;
  evidenceSha256: string;
  pageCount: number;
  placedGraphicCount: number;
  evidenceAttachmentName: string;
}

export class PdfFinalizationError extends Error {
  constructor(
    message: string,
    readonly code:
      | "invalid_source_checksum"
      | "source_checksum_mismatch"
      | "readiness_blocked"
      | "signer_evidence_incomplete"
      | "asset_missing"
      | "asset_checksum_mismatch"
      | "duplicate_asset"
      | "unreferenced_asset"
      | "page_geometry_mismatch"
      | "invalid_pdf",
  ) {
    super(message);
    this.name = "PdfFinalizationError";
  }
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function isSha256(value: string): boolean {
  return /^[a-f0-9]{64}$/.test(value);
}

function normalizeRotation(value: number): PdfPageGeometry["rotation"] {
  const normalized = ((value % 360) + 360) % 360;
  if (normalized === 0 || normalized === 90 || normalized === 180 || normalized === 270) {
    return normalized;
  }
  throw new PdfFinalizationError(
    "Le PDF contient une rotation de page non prise en charge.",
    "page_geometry_mismatch",
  );
}

function assertPageGeometryMatchesPdf(
  supplied: readonly PdfPageGeometry[],
  pdfPages: ReturnType<PDFDocument["getPages"]>,
): void {
  if (supplied.length !== pdfPages.length) {
    throw new PdfFinalizationError(
      "Le nombre de pages fourni ne correspond pas au PDF source.",
      "page_geometry_mismatch",
    );
  }

  const ordered = [...supplied].sort((a, b) => a.pageNumber - b.pageNumber);
  for (let index = 0; index < pdfPages.length; index += 1) {
    const pdfPage = pdfPages[index];
    const geometry = ordered[index];
    if (!pdfPage || !geometry || geometry.pageNumber !== index + 1) {
      throw new PdfFinalizationError(
        "La géométrie des pages est incomplète ou désordonnée.",
        "page_geometry_mismatch",
      );
    }
    const size = pdfPage.getSize();
    const rotation = normalizeRotation(pdfPage.getRotation().angle);
    if (
      Math.abs(size.width - geometry.width) > 0.5
      || Math.abs(size.height - geometry.height) > 0.5
      || rotation !== geometry.rotation
    ) {
      throw new PdfFinalizationError(
        `La géométrie déclarée de la page ${index + 1} ne correspond pas au PDF.`,
        "page_geometry_mismatch",
      );
    }
  }
}

function assertSignerEvidence(signers: readonly SignatureRenderSigner[]): void {
  for (const signer of signers) {
    if (
      !signer.displayName.trim()
      || !signer.consentedAt
      || !signer.consentVersion?.trim()
      || !signer.signedAt
      || !signer.typedSignatureName?.trim()
    ) {
      throw new PdfFinalizationError(
        `Les preuves de consentement ou de signature sont incomplètes pour le signataire ${signer.signerId}.`,
        "signer_evidence_incomplete",
      );
    }
    if (
      Number.isNaN(Date.parse(signer.consentedAt))
      || Number.isNaN(Date.parse(signer.signedAt))
      || Date.parse(signer.signedAt) < Date.parse(signer.consentedAt)
    ) {
      throw new PdfFinalizationError(
        `Les dates de consentement et de signature sont incohérentes pour le signataire ${signer.signerId}.`,
        "signer_evidence_incomplete",
      );
    }
  }
}

function containImage(
  image: PDFImage,
  rect: { x: number; y: number; width: number; height: number },
  rotationDegrees: number,
): { x: number; y: number; width: number; height: number } {
  const radians = (rotationDegrees * Math.PI) / 180;
  const cosine = Math.abs(Math.cos(radians));
  const sine = Math.abs(Math.sin(radians));
  const rotatedWidth = image.width * cosine + image.height * sine;
  const rotatedHeight = image.width * sine + image.height * cosine;
  const scale = Math.min(rect.width / rotatedWidth, rect.height / rotatedHeight);
  const width = image.width * scale;
  const height = image.height * scale;
  return {
    x: rect.x + (rect.width - width) / 2,
    y: rect.y + (rect.height - height) / 2,
    width,
    height,
  };
}

/**
 * Renders a finalized PDF only after source integrity, signer evidence,
 * placement geometry and every referenced PNG asset have been verified.
 * This function does not create a qualified digital signature or certify identity.
 */
export async function renderFinalSignedPdf(
  input: SignatureRenderInput,
): Promise<SignatureRenderResult> {
  if (!isSha256(input.expectedSourceSha256)) {
    throw new PdfFinalizationError(
      "L'empreinte SHA-256 attendue du document source est invalide.",
      "invalid_source_checksum",
    );
  }

  const sourceSha256 = sha256(input.sourcePdf);
  if (sourceSha256 !== input.expectedSourceSha256) {
    throw new PdfFinalizationError(
      "Le document source ne correspond plus à la version approuvée pour signature.",
      "source_checksum_mismatch",
    );
  }

  try {
    createPlacementDocument(input.placements, input.pages);
  } catch {
    throw new PdfFinalizationError(
      "Les placements ou la géométrie des pages ne respectent pas le contrat de validation.",
      "readiness_blocked",
    );
  }

  const blockers = getPdfFinalizationBlockers(input.placements, input.pages, input.signers);
  if (blockers.length > 0) {
    throw new PdfFinalizationError(
      `La finalisation est bloquée : ${blockers.map((item) => item.code).join(", ")}.`,
      "readiness_blocked",
    );
  }
  assertSignerEvidence(input.signers);

  const assetsById = new Map<string, SignatureRenderAsset>();
  for (const asset of input.assets) {
    if (assetsById.has(asset.assetId)) {
      throw new PdfFinalizationError("Un actif graphique est fourni plusieurs fois.", "duplicate_asset");
    }
    if (!isSha256(asset.sha256) || sha256(asset.bytes) !== asset.sha256) {
      throw new PdfFinalizationError(
        `L'empreinte de l'actif ${asset.assetId} ne correspond pas à ses octets.`,
        "asset_checksum_mismatch",
      );
    }
    assetsById.set(asset.assetId, asset);
  }

  const referencedAssetIds = new Set(input.placements.map((placement) => placement.assetId));
  for (const assetId of assetsById.keys()) {
    if (!referencedAssetIds.has(assetId)) {
      throw new PdfFinalizationError(
        "L’actif graphique " + assetId + " n’est référencé par aucun placement.",
        "unreferenced_asset",
      );
    }
  }

  for (const placement of input.placements) {
    if (!assetsById.has(placement.assetId)) {
      throw new PdfFinalizationError(
        `L'actif graphique ${placement.assetId} requis par un placement est absent.`,
        "asset_missing",
      );
    }
  }

  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(input.sourcePdf, { updateMetadata: false });
  } catch {
    throw new PdfFinalizationError("Le document source n'est pas un PDF lisible.", "invalid_pdf");
  }

  const pdfPages = pdf.getPages();
  assertPageGeometryMatchesPdf(input.pages, pdfPages);

  const embeddedAssets = new Map<string, PDFImage>();
  for (const [assetId, asset] of assetsById) {
    if (input.placements.some((placement) => placement.assetId === assetId)) {
      try {
        embeddedAssets.set(assetId, await pdf.embedPng(asset.bytes));
      } catch {
        throw new PdfFinalizationError(
          `L'actif ${assetId} n'est pas une image PNG valide.`,
          "asset_checksum_mismatch",
        );
      }
    }
  }

  const pageByNumber = new Map(pdfPages.map((page, index) => [index + 1, page]));
  const orderedPlacements = [...input.placements].sort((a, b) =>
    a.pageNumber - b.pageNumber
    || a.rect.y - b.rect.y
    || a.rect.x - b.rect.x
    || a.id.localeCompare(b.id),
  );

  for (const placement of orderedPlacements) {
    const page = pageByNumber.get(placement.pageNumber);
    const asset = embeddedAssets.get(placement.assetId);
    const geometry = input.pages.find((candidate) => candidate.pageNumber === placement.pageNumber);
    if (!page || !asset || !geometry) {
      throw new PdfFinalizationError(
        "Un placement référence une page ou un actif indisponible.",
        "asset_missing",
      );
    }
    const rect = toPdfPointRect(placement, geometry);
    const fitted = containImage(asset, rect, placement.rotationDegrees);
    page.drawImage(asset, {
      ...fitted,
      rotate: degrees(placement.rotationDegrees),
      opacity: 1,
    });
  }

  const generatedAt = input.generatedAt ?? new Date();
  const evidenceAttachmentName = `pactora-signature-evidence-${input.requestId}.json`;
  const evidence = {
    dossier_type: "PACTORA_SIGNATURE_FINALIZATION",
    schema_version: 1,
    generated_at: generatedAt.toISOString(),
    request_id: input.requestId,
    document_title: input.documentTitle,
    source_document_sha256: sourceSha256,
    placements: orderedPlacements.map((placement) => ({
      ...placement,
      asset_sha256: assetsById.get(placement.assetId)?.sha256,
    })),
    signers: input.signers.map((signer) => ({
      signer_id: signer.signerId,
      display_name: signer.displayName,
      status: signer.status,
      consented_at: signer.consentedAt,
      consent_version: signer.consentVersion,
      signed_at: signer.signedAt,
      typed_signature_name: signer.typedSignatureName,
    })),
    assets: [...assetsById.values()].sort((a, b) => a.assetId.localeCompare(b.assetId)).map((asset) => ({
      asset_id: asset.assetId,
      sha256: asset.sha256,
      mime_type: "image/png",
      byte_size: asset.bytes.byteLength,
    })),
    audit_events: input.auditEvents,
    assurance_scope: [
      "This dossier records application evidence and source/asset digests.",
      "It is not a qualified electronic signature or an independent identity certification.",
      "The PDF output hash is returned separately and is not self-embedded in this file.",
    ],
  };

  pdf.setTitle(input.documentTitle.slice(0, 250));
  pdf.setSubject("Pactora Sign — document finalisé et dossier de preuve intégré");
  pdf.setCreator("Pactora Sign");
  pdf.setProducer("Pactora Sign / pdf-lib");
  pdf.setKeywords(["Pactora", "signature électronique", "dossier de preuve", input.requestId]);
  pdf.setCreationDate(generatedAt);
  pdf.setModificationDate(generatedAt);
  const evidenceBytes = new TextEncoder().encode(JSON.stringify(evidence, null, 2));
  await pdf.attach(evidenceBytes, evidenceAttachmentName, {
    mimeType: "application/json",
    description: "Dossier de preuve Pactora Sign — données de signature et empreintes.",
    creationDate: generatedAt,
    modificationDate: generatedAt,
  });

  const pdfBytes = await pdf.save({ useObjectStreams: false });
  return {
    pdfBytes,
    sourceSha256,
    finalPdfSha256: sha256(pdfBytes),
    evidenceSha256: sha256(evidenceBytes),
    pageCount: pdfPages.length,
    placedGraphicCount: orderedPlacements.length,
    evidenceAttachmentName,
  };
}
