import { describe, expect, it } from "vitest";
import { exportPactPackage, importPactPackage, PactFormatError, type PactManifest } from "./pact-package";

const manifest: PactManifest = {
  format: "pactora.document",
  formatVersion: 1,
  createdAt: "2026-12-20T17:00:00.000Z",
  producer: { name: "PACTORA", version: "0.1.0" },
  document: {
    id: "11111111-1111-4111-8111-111111111111",
    title: "Document de test",
    kind: "custom",
    locale: "fr-FR",
    pages: [{ id: "page-1", widthPt: 595.28, heightPt: 841.89, orientation: "portrait" }],
    elements: [{
      id: "text-1", pageId: "page-1", kind: "text", x: 24, y: 32,
      width: 240, height: 48, rotation: 0, zIndex: 1, text: "PACTORA",
    }],
  },
  assets: [],
};

describe("PACTORA .pact package engine", () => {
  it("exports and reimports a document while preserving its structure", () => {
    const bytes = exportPactPackage(manifest, new Map());
    const imported = importPactPackage(bytes);
    expect(imported.manifest.document.title).toBe("Document de test");
    expect(imported.manifest.document.elements[0].text).toBe("PACTORA");
    expect(imported.assets.size).toBe(0);
    expect(imported.warnings).toEqual([]);
  });

  it("writes a ZIP container with the required manifest entry", () => {
    const bytes = exportPactPackage(manifest, new Map());
    expect(new TextDecoder().decode(bytes.slice(0, 4))).toBe("PK\u0003\u0004");
    expect(new TextDecoder().decode(bytes)).toContain("manifest.json");
  });

  it("rejects truncated or non-ZIP input", () => {
    expect(() => importPactPackage(new Uint8Array([1, 2, 3]))).toThrow(PactFormatError);
  });

  it("rejects unsupported format versions", () => {
    expect(() => exportPactPackage({ ...manifest, formatVersion: 2 } as unknown as PactManifest, new Map())).toThrow(/Version de format/);
  });

  it("rejects duplicate element identifiers", () => {
    const invalid = structuredClone(manifest);
    invalid.document.elements.push({ ...invalid.document.elements[0] });
    expect(() => exportPactPackage(invalid, new Map())).toThrow(/identifiant dupliqué/);
  });

  it("rejects references to unknown pages", () => {
    const invalid = structuredClone(manifest);
    invalid.document.elements[0].pageId = "missing-page";
    expect(() => exportPactPackage(invalid, new Map())).toThrow(/Référence de page inconnue/);
  });

  it("rejects asset paths that could escape the package", () => {
    const invalid = structuredClone(manifest);
    invalid.assets = [{ path: "assets/../outside.png", mediaType: "image/png", sizeBytes: 8, sha256: "0".repeat(64) }];
    expect(() => exportPactPackage(invalid, new Map())).toThrow(/Chemin d’archive/);
  });
});
