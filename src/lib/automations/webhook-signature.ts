import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

export function generateWebhookSecret(): string {
  return randomBytes(32).toString("base64url");
}

export function signWebhookPayload(secret: string, timestamp: string, idempotencyKey: string, rawBody: string): string {
  return createHmac("sha256", secret).update(timestamp + "." + idempotencyKey + "." + rawBody, "utf8").digest("hex");
}

export function verifyWebhookSignature(secret: string, timestamp: string, idempotencyKey: string, rawBody: string, supplied: string): boolean {
  if (!secret || !/^v1=[0-9a-f]{64}$/i.test(supplied)) return false;
  const expected = Buffer.from("v1=" + signWebhookPayload(secret, timestamp, idempotencyKey, rawBody), "utf8");
  const actual = Buffer.from(supplied, "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
