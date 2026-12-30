import { describe, expect, it } from "vitest";
import { inspectPactManifest } from "./pact-validation";

const valid = {
  format: "pactora.document",
  formatVersion: 1,
  createdAt: "2026-12-20T17:00:00.000Z",
  producer: { name: "PACTORA", version: "1.0.0" },
  document: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Document",
    kind: "custom",
    locale: "fr-FR",
    pages: [{ id: "page-1", widthPt: 595, heightPt: 842, orientation: "portrait" }],
    elements: [{ id: "text-1", pageId: "page-1", kind: "text", x: 20, y: 20, width: 100, height: 30, rotation: 0, zIndex: 1, text: "Hello" }],
  },
  assets: [],
};

describe("PACT manifest diagnostics", () => {
  it("returns a valid report for a valid v1 manifest", () => {
    expect(inspectPactManifest(valid)).toEqual({ valid: true, issues: [] });
  });

  it("reports multiple issues with precise JSON paths", () => {
    const invalid = structuredClone(valid);
    invalid.document.pages[0].widthPt = 0;
    invalid.document.elements[0].x = 900;
    const report = inspectPactManifest(invalid);
    expect(report.valid).toBe(false);
    expect(report.issues.map((issue) => issue.path)).toContain("$.document.pages[0].widthPt");
    expect(report.issues.map((issue) => issue.path)).toContain("$.document.elements[0]");
  });

  it("does not mutate the source manifest", () => {
    const input = structuredClone(valid);
    const before = JSON.stringify(input);
    inspectPactManifest(input);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("reports image references missing from the asset manifest", () => {
    const invalid = structuredClone(valid);
    const element = invalid.document.elements[0] as unknown as Record<string, unknown>;
    element.kind = "image";
    element.assetPath = "assets/missing.png";
    const report = inspectPactManifest(invalid);
    expect(report.issues.some((issue) => issue.code === "ASSET_REFERENCE_UNDECLARED")).toBe(true);
  });

  it("identifies duplicate identifiers", () => {
    const invalid = structuredClone(valid);
    invalid.document.elements.push({ ...invalid.document.elements[0] });
    expect(inspectPactManifest(invalid).issues.some((issue) => issue.code === "ELEMENT_ID_DUPLICATE")).toBe(true);
  });
});
