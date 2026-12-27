import { describe, expect, it } from "vitest";
import {
  detectDocumentAssetMime,
  documentAssetExtension,
  isDocumentAssetCategoryCompatible,
  isDocumentAssetPdfBrandCompatible,
  isValidImageStudioProject,
} from "./document-asset-validation";

const encoder = new TextEncoder();
const validProject = {
  version: 1,
  snapshot: {
    json: { objects: [{ type: "image", src: "data:image/png;base64,aGVsbG8=" }] },
    rotation: 0,
    straighten: 0,
    adjustments: {},
    looks: [],
    frame: "none",
  },
  artboard: null,
};

describe("document asset validation", () => {
  it("detects supported formats from their file signatures", () => {
    expect(detectDocumentAssetMime(Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))).toBe("image/png");
    expect(detectDocumentAssetMime(Uint8Array.from([0xff, 0xd8, 0xff, 0x00]))).toBe("image/jpeg");
    expect(detectDocumentAssetMime(Uint8Array.from([..."RIFFxxxxWEBP"].map((char) => char.charCodeAt(0))))).toBe("image/webp");
    expect(detectDocumentAssetMime(Uint8Array.from([..."%PDF-"].map((char) => char.charCodeAt(0))))).toBe("application/pdf");
  });

  it("rejects spoofed MIME types and active SVG content", () => {
    expect(detectDocumentAssetMime(Uint8Array.from([..."<svg"].map((char) => char.charCodeAt(0))))).toBeNull();
    expect(detectDocumentAssetMime(Uint8Array.from([0, 1, 2, 3]))).toBeNull();
  });

  it("allows PDF or image backgrounds while keeping other categories image-only", () => {
    expect(isDocumentAssetCategoryCompatible("background", "application/pdf")).toBe(true);
    expect(isDocumentAssetCategoryCompatible("logo", "image/png")).toBe(true);
    expect(isDocumentAssetCategoryCompatible("signature", "image/webp")).toBe(true);
    expect(isDocumentAssetCategoryCompatible("background", "image/png")).toBe(true);
    expect(isDocumentAssetCategoryCompatible("background", "image/webp")).toBe(true);
    expect(isDocumentAssetCategoryCompatible("logo", "application/pdf")).toBe(false);
    expect(isDocumentAssetCategoryCompatible("stamp", "application/pdf")).toBe(false);
    expect(isDocumentAssetCategoryCompatible("unexpected", "image/png")).toBe(false);
    expect(isDocumentAssetCategoryCompatible("project", "application/json")).toBe(true);
    expect(isDocumentAssetCategoryCompatible("other", "application/json")).toBe(false);
    expect(isDocumentAssetCategoryCompatible("project", "image/png")).toBe(false);
  });

  it("validates versioned native scenes and rejects external image URLs", () => {
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(validProject)))).toBe(true);
    const externalImage = structuredClone(validProject);
    externalImage.snapshot.json.objects[0].src = "https://example.com/image.png";
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(externalImage)))).toBe(false);
    const nonStringSource = structuredClone(validProject);
    (nonStringSource.snapshot.json.objects[0] as { src: unknown }).src = { url: "https://example.com/image.png" };
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(nonStringSource)))).toBe(false);
    const invalidAdjustments = structuredClone(validProject);
    (invalidAdjustments.snapshot as { adjustments: unknown }).adjustments = [];
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(invalidAdjustments)))).toBe(false);
    const arrayScene = structuredClone(validProject);
    (arrayScene.snapshot as { json: unknown }).json = [];
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(arrayScene)))).toBe(false);
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify({ version: 1, snapshot: {} })))).toBe(false);
    expect(isValidImageStudioProject(encoder.encode("<script>alert(1)</script>"))).toBe(false);
  });

  it("rejects oversized, deeply nested and over-dimensioned native projects", () => {
    expect(isValidImageStudioProject(new Uint8Array(8 * 1024 * 1024 + 1))).toBe(false);

    const invalidArtboard = structuredClone(validProject);
    (invalidArtboard as { artboard: unknown }).artboard = { width: 8193, height: 100 };
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(invalidArtboard)))).toBe(false);

    const invalidZeroArtboard = structuredClone(validProject);
    (invalidZeroArtboard as { artboard: unknown }).artboard = { width: 0, height: 100 };
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(invalidZeroArtboard)))).toBe(false);

    const deeplyNested = structuredClone(validProject);
    let nested: unknown = "leaf";
    for (let depth = 0; depth < 45; depth += 1) nested = [nested];
    (deeplyNested.snapshot.json as Record<string, unknown>).extension = nested;
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(deeplyNested)))).toBe(false);

    const oversizedArray = structuredClone(validProject);
    (oversizedArray.snapshot.json as Record<string, unknown>).extension = Array(5001).fill(null);
    expect(isValidImageStudioProject(encoder.encode(JSON.stringify(oversizedArray)))).toBe(false);
  });

  it("accepts embedded image data only and rejects transient or active-content sources", () => {
    for (const src of [
      "blob:https://pactora.example/1234",
      "https://cdn.example/image.png",
      "data:image/svg+xml;base64,PHN2Zz48L3N2Zz4=",
      "data:text/html;base64,PGgxPk5vPC9oMT4=",
      "data:image/png;base64,not valid base64!",
      "data:image/png;base64,a===",
      "data:image/png;base64,",
    ]) {
      const invalid = structuredClone(validProject);
      invalid.snapshot.json.objects[0].src = src;
      expect(isValidImageStudioProject(encoder.encode(JSON.stringify(invalid)))).toBe(false);
    }
  });

  it("limits automatically embedded PDF logos and stamps to small PNG or JPEG assets", () => {
    expect(isDocumentAssetPdfBrandCompatible("logo", "image/png", 1024)).toBe(true);
    expect(isDocumentAssetPdfBrandCompatible("stamp", "image/jpeg", 2 * 1024 * 1024)).toBe(true);
    expect(isDocumentAssetPdfBrandCompatible("logo", "image/webp", 1024)).toBe(false);
    expect(isDocumentAssetPdfBrandCompatible("signature", "image/png", 1024)).toBe(false);
    expect(isDocumentAssetPdfBrandCompatible("stamp", "image/png", 3 * 1024 * 1024)).toBe(false);
  });

  it("maps supported MIME types to safe storage extensions", () => {
    expect(documentAssetExtension("image/png")).toBe("png");
    expect(documentAssetExtension("image/jpeg")).toBe("jpg");
    expect(documentAssetExtension("image/webp")).toBe("webp");
    expect(documentAssetExtension("application/pdf")).toBe("pdf");
    expect(documentAssetExtension("application/json")).toBe("json");
  });
});
