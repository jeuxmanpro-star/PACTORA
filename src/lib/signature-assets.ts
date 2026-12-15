import { z } from "zod";

export const MAX_SIGNATURE_ASSET_BYTES = 8 * 1024 * 1024;
export const MAX_SIGNATURE_ASSET_DIMENSION = 4000;

export const signatureAssetTypeSchema = z.enum(["signature", "stamp"]);
export const signatureAssetLabelSchema = z.string().trim().min(2).max(100);
const uuidSchema = z.string().uuid();

export function buildSignatureAssetStoragePath(input: { organizationId: string; assetId: string }): string {
  const organizationId = uuidSchema.parse(input.organizationId);
  const assetId = uuidSchema.parse(input.assetId);
  return `${organizationId}/${assetId}/${assetId}.png`;
}

export function inspectSignaturePng(bytes: Uint8Array): { width: number; height: number } | null {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (bytes.length < 24 || !signature.every((byte, index) => bytes[index] === byte)) return null;
  if (bytes[12] !== 0x49 || bytes[13] !== 0x48 || bytes[14] !== 0x44 || bytes[15] !== 0x52) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const width = view.getUint32(16, false);
  const height = view.getUint32(20, false);
  if (!width || !height || width > MAX_SIGNATURE_ASSET_DIMENSION || height > MAX_SIGNATURE_ASSET_DIMENSION) return null;
  return { width, height };
}
