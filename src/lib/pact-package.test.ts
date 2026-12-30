import { describe, expect, it } from "vitest";
import { exportPactPackage, importPactPackage, PACT_LIMITS, PactFormatError, type PactManifest } from "./pact-package";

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

  it("rejects elements extending beyond their page bounds", () => {
    const invalid = structuredClone(manifest);
    invalid.document.elements[0].x = 500;
    expect(() => exportPactPackage(invalid, new Map())).toThrow(/dépasse les limites de sa page/);
  });

  it("rejects page dimensions that contradict the declared orientation", () => {
    const invalid = structuredClone(manifest);
    invalid.document.pages[0].orientation = "landscape";
    expect(() => exportPactPackage(invalid, new Map())).toThrow(/orientation paysage/);
  });

  it("rejects asset paths that could escape the package", () => {
    const invalid = structuredClone(manifest);
    invalid.assets = [{ path: "assets/../outside.png", mediaType: "image/png", sizeBytes: 8, sha256: "0".repeat(64) }];
    expect(() => exportPactPackage(invalid, new Map())).toThrow(/Chemin d’archive/);
  });

  it("round-trips a referenced image asset and verifies its declared integrity", () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const imageManifest = structuredClone(manifest);
    imageManifest.document.elements.push({
      id: "image-1", pageId: "page-1", kind: "image", x: 24, y: 96,
      width: 64, height: 64, rotation: 0, zIndex: 2, assetPath: "assets/logo.png",
    });
    const bytes = exportPactPackage(imageManifest, new Map([["assets/logo.png", png]]));
    const imported = importPactPackage(bytes);
    expect(imported.assets.get("assets/logo.png")).toEqual(png);
    expect(imported.manifest.assets[0].sizeBytes).toBe(png.length);
    expect(imported.manifest.assets[0].sha256).toMatch(/^[a-f0-9]{64}$/);
  });

  it("reports package assets that are not referenced by a document element", () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const bytes = exportPactPackage(manifest, new Map([["assets/unused.png", png]]));
    const imported = importPactPackage(bytes);
    expect(imported.warnings).toContain("Ressource non référencée ignorée : assets/unused.png");
  });

  it("rejects an image whose bytes do not match its declared media type", () => {
    const invalidImage = new Uint8Array([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(() => exportPactPackage(manifest, new Map([["assets/logo.png", invalidImage]]))).toThrow(/Format d’image non pris en charge/);
  });


  it("rejects an asset whose ZIP checksum has been altered", () => {
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const bytes = exportPactPackage(manifest, new Map([["assets/logo.png", png]]));
    const name = new TextEncoder().encode("assets/logo.png");
    let centralNameOffset = -1;
    for (let i = bytes.length - name.length; i >= 46; i--) {
      if (name.every((value, index) => bytes[i + index] === value)
        && bytes[i - 46] === 0x50 && bytes[i - 45] === 0x4b
        && bytes[i - 44] === 0x01 && bytes[i - 43] === 0x02) {
        centralNameOffset = i;
        break;
      }
    }
    expect(centralNameOffset).toBeGreaterThan(0);
    bytes[centralNameOffset - 30] ^= 0xff;
    expect(() => importPactPackage(bytes)).toThrow(/En-têtes ZIP locaux et répertoire central incohérents/);
  });

  it("rejects local ZIP headers that disagree with the central directory", () => {
    const bytes = exportPactPackage(manifest, new Map());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    view.setUint32(14, 0, true);
    expect(() => importPactPackage(bytes)).toThrow(/En-têtes ZIP locaux et répertoire central incohérents/);
  });

  it("rejects an oversized manifest from its declared ZIP size before decompression", () => {
    const bytes = exportPactPackage(manifest, new Map());
    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    let eocd = -1;
    for (let index = bytes.length - 22; index >= 0; index--) {
      if (view.getUint32(index, true) === 0x06054b50) { eocd = index; break; }
    }
    expect(eocd).toBeGreaterThanOrEqual(0);
    const centralOffset = view.getUint32(eocd + 16, true);
    view.setUint32(centralOffset + 24, PACT_LIMITS.manifestBytes + 1, true);
    expect(() => importPactPackage(bytes)).toThrow(/Entrée de taille ou de type interdit/);
  });


  it("rejects non-canonical Unicode and bidirectional control characters in archive paths", () => {
    const decomposed = "assets/cafe\u0301.png";
    const bidi = "assets/logo\u202Egnp.exe";
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const invalidUnicode = structuredClone(manifest);
    invalidUnicode.assets = [{ path: decomposed, mediaType: "image/png", sizeBytes: 8, sha256: "0".repeat(64) }];
    expect(() => exportPactPackage(invalidUnicode, new Map([[decomposed, png]]))).toThrow(/Chemin d’archive interdit ou non canonique/);
    const invalidBidi = structuredClone(manifest);
    invalidBidi.assets = [{ path: bidi, mediaType: "image/png", sizeBytes: 8, sha256: "0".repeat(64) }];
    expect(() => exportPactPackage(invalidBidi, new Map([[bidi, png]]))).toThrow(/Chemin d’archive interdit ou non canonique/);
  });

  it("rejects excessively deep and long archive paths", () => {
    const deepPath = "assets/a/b/c/d/e/f/g/logo.png";
    const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
    const invalid = structuredClone(manifest);
    invalid.assets = [{ path: deepPath, mediaType: "image/png", sizeBytes: 8, sha256: "0".repeat(64) }];
    expect(() => exportPactPackage(invalid, new Map([[deepPath, png]]))).toThrow(/Chemin d’archive trop profond/);
    const longPath = "assets/" + "x".repeat(241) + ".png";
    const tooLong = structuredClone(manifest);
    tooLong.assets = [{ path: longPath, mediaType: "image/png", sizeBytes: 8, sha256: "0".repeat(64) }];
    expect(() => exportPactPackage(tooLong, new Map([[longPath, png]]))).toThrow(/Chemin d’archive interdit ou non canonique/);
  });

});
