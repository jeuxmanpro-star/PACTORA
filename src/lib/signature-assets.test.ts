import { describe, expect, it } from "vitest";
import { buildSignatureAssetStoragePath, inspectSignaturePng } from "./signature-assets";

function pngHeader(width: number, height: number) {
  const bytes = new Uint8Array(24);
  bytes.set([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a], 0);
  bytes.set([0x49,0x48,0x44,0x52], 12);
  new DataView(bytes.buffer).setUint32(16, width, false);
  new DataView(bytes.buffer).setUint32(20, height, false);
  return bytes;
}

describe("signature asset validation", () => {
  it("builds an organization-scoped, deterministic private object path", () => {
    const path = buildSignatureAssetStoragePath({
      organizationId: "11111111-1111-4111-8111-111111111111",
      assetId: "22222222-2222-4222-8222-222222222222",
    });
    expect(path).toBe("11111111-1111-4111-8111-111111111111/22222222-2222-4222-8222-222222222222/22222222-2222-4222-8222-222222222222.png");
  });

  it("rejects malformed UUIDs before building a storage path", () => {
    expect(() => buildSignatureAssetStoragePath({ organizationId: "bad", assetId: "bad" })).toThrow();
  });

  it("reads valid PNG IHDR dimensions", () => {
    expect(inspectSignaturePng(pngHeader(1200, 600))).toEqual({ width: 1200, height: 600 });
  });

  it("rejects wrong signatures, zero dimensions and oversized images", () => {
    expect(inspectSignaturePng(new Uint8Array(24))).toBeNull();
    expect(inspectSignaturePng(pngHeader(0, 1))).toBeNull();
    expect(inspectSignaturePng(pngHeader(4001, 1))).toBeNull();
  });
});
