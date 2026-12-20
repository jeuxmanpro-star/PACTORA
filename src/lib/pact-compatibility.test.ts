import { describe, expect, it } from "vitest";
import { inspectPactCompatibility, migratePactManifestToCurrent, PactCompatibilityError } from "./pact-compatibility";

const v1 = { format: "pactora.document", formatVersion: 1, document: { title: "Test" } };

describe("PACT format compatibility", () => {
  it("accepts the current format version", () => {
    expect(inspectPactCompatibility(v1)).toMatchObject({ status: "supported", canOpen: true, detectedVersion: 1 });
    expect(migratePactManifestToCurrent(v1)).toEqual(v1);
  });

  it("requires an explicit migration for older formats", () => {
    const report = inspectPactCompatibility({ ...v1, formatVersion: 0 });
    expect(report.status).toBe("invalid");
    const old = { ...v1, formatVersion: 0.5 };
    expect(inspectPactCompatibility(old).status).toBe("invalid");
  });

  it("blocks newer formats without attempting to reinterpret them", () => {
    const report = inspectPactCompatibility({ ...v1, formatVersion: 2 });
    expect(report).toMatchObject({ status: "newer-version", canOpen: false, canMigrate: false });
    expect(() => migratePactManifestToCurrent({ ...v1, formatVersion: 2 })).toThrow(PactCompatibilityError);
  });

  it("rejects malformed format identifiers and versions", () => {
    expect(inspectPactCompatibility({ ...v1, format: "other" }).status).toBe("invalid");
    expect(inspectPactCompatibility({ ...v1, formatVersion: "1" }).status).toBe("invalid");
    expect(inspectPactCompatibility(null).status).toBe("invalid");
  });
});
