import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function generateWebhookSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function hashWebhookSecret(secret: string): string {
  return createHash("sha256").update(secret, "utf8").digest("hex");
}

/**
 * The database stores only SHA-256(secret). That digest is used as the HMAC key,
 * so the original secret is shown once and never persisted in plaintext.
 */
export function signWebhookPayload(secretHash: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", Buffer.from(secretHash, "hex"))
    .update(timestamp + "." + rawBody, "utf8")
    .digest("hex");
}

export function verifyWebhookSignature(
  secretHash: string, timestamp: string, rawBody: string, supplied: string,
): boolean {
  if (!/^[0-9a-f]{64}$/i.test(secretHash) || !/^v1=[0-9a-f]{64}$/i.test(supplied)) return false;
  const expected = Buffer.from("v1=" + signWebhookPayload(secretHash, timestamp, rawBody), "utf8");
  const actual = Buffer.from(supplied, "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
