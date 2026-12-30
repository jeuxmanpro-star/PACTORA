import { describe, expect, it } from "vitest";
import { inspectPactCompatibility, migratePactManifestToCurrent, PactCompatibilityError } from "./pact-compatibility";

const v1 = {
  format: "pactora.document",
  formatVersion: 1,
  createdAt: "2026-12-20T17:00:00.000Z",
  producer: { name: "PACTORA", version: "1.0.0" },
  document: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Test",
    kind: "custom",
    locale: "fr-FR",
    pages: [{ id: "page-1", widthPt: 595, heightPt: 842, orientation: "portrait" }],
    elements: [],
  },
  assets: [],
};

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

  it("refuses to migrate a current-version manifest with an invalid document structure", () => {
    const invalid = { ...v1, document: { ...v1.document, title: "" } };
    expect(inspectPactCompatibility(invalid).status).toBe("supported");
    expect(() => migratePactManifestToCurrent(invalid)).toThrow(PactCompatibilityError);
  });

  it("returns an independent copy and never mutates the source", () => {
    const migrated = migratePactManifestToCurrent(v1);
    expect(migrated).toEqual(v1);
    expect(migrated).not.toBe(v1);
    expect(migrated.document).not.toBe(v1.document);
  });

  it("rejects malformed format identifiers and versions", () => {
    expect(inspectPactCompatibility({ ...v1, format: "other" }).status).toBe("invalid");
    expect(inspectPactCompatibility({ ...v1, formatVersion: "1" }).status).toBe("invalid");
    expect(inspectPactCompatibility(null).status).toBe("invalid");
  });
});
