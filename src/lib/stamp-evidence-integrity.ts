export interface StampEvidencePlacement {
  stamp_id: string;
  stamp_name: string;
  stamp_sha256: string;
  page_number: number;
  x: number;
  y: number;
  width: number;
  height: number;
  rotation: number;
}

export interface StampEvidenceVerificationInput {
  recordedSourceChecksum: string;
  recordedOutputChecksum: string;
  sourceVersionChecksum: string;
  outputVersionChecksum: string;
  observedSourceChecksum: string;
  observedOutputChecksum: string;
  placementCount: number;
  placements: unknown;
}

export interface StampEvidenceVerification {
  status: "verified" | "mismatch";
  sourceIntegrity: boolean;
  outputIntegrity: boolean;
  versionLinkIntegrity: boolean;
  placementIntegrity: boolean;
  mismatchCodes: string[];
}

const SHA256 = /^[a-f0-9]{64}$/;

export function verifyStampEvidenceSnapshot(
  input: StampEvidenceVerificationInput,
): StampEvidenceVerification {
  const sourceIntegrity = SHA256.test(input.recordedSourceChecksum)
    && SHA256.test(input.observedSourceChecksum)
    && input.recordedSourceChecksum === input.observedSourceChecksum;
  const outputIntegrity = SHA256.test(input.recordedOutputChecksum)
    && SHA256.test(input.observedOutputChecksum)
    && input.recordedOutputChecksum === input.observedOutputChecksum;
  const versionLinkIntegrity = SHA256.test(input.sourceVersionChecksum)
    && SHA256.test(input.outputVersionChecksum)
    && input.sourceVersionChecksum === input.recordedSourceChecksum
    && input.outputVersionChecksum === input.recordedOutputChecksum;

  const placements = Array.isArray(input.placements) ? input.placements : [];
  const placementIntegrity = Number.isInteger(input.placementCount)
    && input.placementCount >= 1
    && input.placementCount <= 30
    && placements.length === input.placementCount
    && placements.every((item) => {
      if (!item || typeof item !== "object") return false;
      const placement = item as Partial<StampEvidencePlacement>;
      return typeof placement.stamp_id === "string"
        && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(placement.stamp_id)
        && typeof placement.stamp_name === "string"
        && placement.stamp_name.trim().length > 0
        && placement.stamp_name.length <= 120
        && typeof placement.stamp_sha256 === "string"
        && SHA256.test(placement.stamp_sha256)
        && Number.isInteger(placement.page_number)
        && Number(placement.page_number) >= 1
        && Number(placement.page_number) <= 1000
        && [placement.x, placement.y, placement.width, placement.height].every(
          (value) => typeof value === "number" && Number.isFinite(value),
        )
        && Number(placement.x) >= 0
        && Number(placement.y) >= 0
        && Number(placement.width) > 0
        && Number(placement.height) > 0
        && Number(placement.x) + Number(placement.width) <= 1
        && Number(placement.y) + Number(placement.height) <= 1
        && Number.isInteger(placement.rotation)
        && Number(placement.rotation) >= 0
        && Number(placement.rotation) <= 359;
    });

  const mismatchCodes: string[] = [];
  if (!sourceIntegrity) mismatchCodes.push("source_checksum_mismatch");
  if (!outputIntegrity) mismatchCodes.push("output_checksum_mismatch");
  if (!versionLinkIntegrity) mismatchCodes.push("version_link_mismatch");
  if (!placementIntegrity) mismatchCodes.push("placement_snapshot_invalid");

  return {
    status: mismatchCodes.length === 0 ? "verified" : "mismatch",
    sourceIntegrity,
    outputIntegrity,
    versionLinkIntegrity,
    placementIntegrity,
    mismatchCodes,
  };
}
