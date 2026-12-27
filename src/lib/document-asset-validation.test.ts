import { describe, expect, it } from "vitest";
import {
  detectDocumentAssetMime,
  documentAssetExtension,
  isDocumentAssetCategoryCompatible,
  isDocumentAssetPdfBrandCompatible,
} from "./document-asset-validation";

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
  });
});
