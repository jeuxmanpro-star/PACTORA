import {
  createPlacementDocument,
  type PdfPageGeometry,
  type SignaturePlacement,
} from "./signature-placement";

export type FinalizationSignerStatus = "pending" | "signed" | "declined" | "expired";
export type FinalizationAssetStatus = "upload_pending" | "ready" | "failed" | "archived";

export interface FinalizationSigner {
  id: string;
  status: FinalizationSignerStatus;
  signedAt: string | null;
  consentedAt: string | null;
  consentVersion: string | null;
  typedSignatureName: string | null;
}

export interface FinalizationAsset {
  id: string;
  status: FinalizationAssetStatus;
}

export interface SignatureFinalizationInput {
  documentSha256: string;
  signers: readonly FinalizationSigner[];
  assets: readonly FinalizationAsset[];
  pages: readonly PdfPageGeometry[];
  placements: readonly SignaturePlacement[];
  expectedConsentVersion?: string;
}

export type FinalizationIssueCode =
  | "invalid_document_digest"
  | "no_signers"
  | "no_pages"
  | "no_placements"
  | "duplicate_signer"
  | "duplicate_asset"
  | "invalid_placement_document"
  | "unknown_signer"
  | "missing_asset"
  | "asset_not_ready"
  | "signer_not_signed"
  | "signer_missing_signature_time"
  | "signer_missing_consent"
  | "signer_missing_consent_version"
  | "signer_missing_typed_name";

export interface FinalizationIssue {
  code: FinalizationIssueCode;
  message: string;
  subjectId?: string;
}

export interface SignatureFinalizationReadiness {
  ready: boolean;
  issueCount: number;
  issues: FinalizationIssue[];
}

/**
 * Evaluates whether a signature ceremony has enough validated evidence and
 * ready visual assets to enter PDF generation. This is a gate, not a PDF
 * renderer and not a legal qualification of the electronic signature.
 */
export function evaluateSignatureFinalization(
  input: SignatureFinalizationInput,
): SignatureFinalizationReadiness {
  const issues: FinalizationIssue[] = [];
  const add = (code: FinalizationIssueCode, message: string, subjectId?: string) => {
    issues.push({ code, message, ...(subjectId ? { subjectId } : {}) });
  };

  if (!/^[a-f0-9]{64}$/.test(input.documentSha256)) {
    add("invalid_document_digest", "The source document must have a valid SHA-256 digest.");
  }
  if (input.signers.length === 0) add("no_signers", "At least one signer is required.");
  if (input.pages.length === 0) add("no_pages", "The source PDF must contain at least one page.");
  if (input.placements.length === 0) add("no_placements", "At least one signature or stamp placement is required.");

  const signerById = new Map<string, FinalizationSigner>();
  for (const signer of input.signers) {
    if (!signer.id.trim() || signerById.has(signer.id)) {
      add("duplicate_signer", "Signer identifiers must be non-empty and unique.", signer.id);
      continue;
    }
    signerById.set(signer.id, signer);
  }

  const assetById = new Map<string, FinalizationAsset>();
  for (const asset of input.assets) {
    if (!asset.id.trim() || assetById.has(asset.id)) {
      add("duplicate_asset", "Asset identifiers must be non-empty and unique.", asset.id);
      continue;
    }
    assetById.set(asset.id, asset);
  }

  try {
    createPlacementDocument(input.placements, input.pages);
  } catch (error) {
    add(
      "invalid_placement_document",
      error instanceof Error ? error.message : "The placement document is invalid.",
    );
  }

  for (const placement of input.placements) {
    if (!signerById.has(placement.signerId)) {
      add("unknown_signer", "A placement references a signer outside this request.", placement.signerId);
    }
    const asset = assetById.get(placement.assetId);
    if (!asset) {
      add("missing_asset", "A placement references an asset that is not registered.", placement.assetId);
    } else if (asset.status !== "ready") {
      add("asset_not_ready", "Every placed signature or stamp asset must be ready and active.", asset.id);
    }
  }

  const expectedConsentVersion = input.expectedConsentVersion ?? "pactora-sign-consent-v1";
  for (const signer of input.signers) {
    if (signer.status !== "signed") {
      add("signer_not_signed", "Every signer must complete the signing action before PDF generation.", signer.id);
      continue;
    }
    if (!signer.signedAt || Number.isNaN(Date.parse(signer.signedAt))) {
      add("signer_missing_signature_time", "A completed signer must have a valid signing timestamp.", signer.id);
    }
    if (!signer.consentedAt || Number.isNaN(Date.parse(signer.consentedAt))) {
      add("signer_missing_consent", "A completed signer must have an explicit, timestamped consent record.", signer.id);
    }
    if (signer.consentVersion !== expectedConsentVersion) {
      add("signer_missing_consent_version", "The signer must reference the active consent text version.", signer.id);
    }
    if (!signer.typedSignatureName?.trim()) {
      add("signer_missing_typed_name", "A completed signer must have a confirmed typed signature name.", signer.id);
    }
  }

  return { ready: issues.length === 0, issueCount: issues.length, issues };
}
