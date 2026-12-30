import { describe, expect, it } from "vitest";
import { verifyStampEvidenceSnapshot, type StampEvidenceVerificationInput } from "./stamp-evidence-integrity";

const digestA = "a".repeat(64);
const digestB = "b".repeat(64);
const placement = {
  stamp_id: "10000000-0000-4000-8000-000000000001",
  stamp_name: "Cachet officiel",
  stamp_sha256: "c".repeat(64),
  page_number: 1,
  x: 0.1,
  y: 0.2,
  width: 0.25,
  height: 0.2,
  rotation: 90,
};

const validInput: StampEvidenceVerificationInput = {
  recordedSourceChecksum: digestA,
  recordedOutputChecksum: digestB,
  sourceVersionChecksum: digestA,
  outputVersionChecksum: digestB,
  observedSourceChecksum: digestA,
  observedOutputChecksum: digestB,
  placementCount: 1,
  placements: [placement],
};

describe("immutable stamp evidence verification", () => {
  it("accepts matching source, output and placement evidence", () => {
    expect(verifyStampEvidenceSnapshot(validInput)).toMatchObject({
      status: "verified",
      sourceIntegrity: true,
      outputIntegrity: true,
      versionLinkIntegrity: true,
      placementIntegrity: true,
      mismatchCodes: [],
    });
  });

  it("detects changed source and output bytes independently", () => {
    expect(verifyStampEvidenceSnapshot({
      ...validInput,
      observedSourceChecksum: digestB,
      observedOutputChecksum: digestA,
    })).toMatchObject({
      status: "mismatch",
      sourceIntegrity: false,
      outputIntegrity: false,
      mismatchCodes: ["source_checksum_mismatch", "output_checksum_mismatch"],
    });
  });

  it("detects a version record that no longer matches the evidence snapshot", () => {
    expect(verifyStampEvidenceSnapshot({
      ...validInput,
      outputVersionChecksum: digestA,
    })).toMatchObject({
      status: "mismatch",
      versionLinkIntegrity: false,
      mismatchCodes: ["version_link_mismatch"],
    });
  });

  it("rejects missing, malformed or geometrically impossible placement snapshots", () => {
    for (const placements of [
      null,
      [],
      [{ ...placement, stamp_sha256: "bad" }],
      [{ ...placement, x: 0.9, width: 0.2 }],
      [{ ...placement, page_number: 0 }],
    ]) {
      expect(verifyStampEvidenceSnapshot({ ...validInput, placements }).placementIntegrity).toBe(false);
    }
  });

  it("rejects placement counts outside the supported range", () => {
    expect(verifyStampEvidenceSnapshot({ ...validInput, placementCount: 31 }).placementIntegrity).toBe(false);
  });

  it("rejects malformed stamp identity, digest, rotation and page bounds", () => {
    const invalidPlacements = [
      { ...placement, stamp_id: "not-a-uuid" },
      { ...placement, stamp_sha256: "g".repeat(64) },
      { ...placement, rotation: 360 },
      { ...placement, page_number: 1001 },
      { ...placement, stamp_name: " ".repeat(3) },
    ];

    for (const invalidPlacement of invalidPlacements) {
      expect(verifyStampEvidenceSnapshot({
        ...validInput,
        placements: [invalidPlacement],
      }).placementIntegrity).toBe(false);
    }
  });

  it("rejects non-finite and out-of-page coordinates", () => {
    const invalidPlacements = [
      { ...placement, x: Number.NaN },
      { ...placement, y: Number.POSITIVE_INFINITY },
      { ...placement, width: 0 },
      { ...placement, height: -0.1 },
      { ...placement, y: 0.9, height: 0.2 },
    ];

    for (const invalidPlacement of invalidPlacements) {
      expect(verifyStampEvidenceSnapshot({
        ...validInput,
        placements: [invalidPlacement],
      }).placementIntegrity).toBe(false);
    }
  });

  it("rejects snapshots whose declared placement count differs from the evidence", () => {
    expect(verifyStampEvidenceSnapshot({
      ...validInput,
      placementCount: 2,
      placements: [placement],
    })).toMatchObject({
      status: "mismatch",
      placementIntegrity: false,
      mismatchCodes: ["placement_snapshot_invalid"],
    });
  });
});
