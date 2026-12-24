import { createCipheriv, createDecipheriv, createHmac, createHash, randomBytes, timingSafeEqual } from "node:crypto";

export type EncryptedWebhookSecret = { secret_ciphertext: string; secret_iv: string; secret_tag: string };

export function generateWebhookSecret(): string { return randomBytes(32).toString("base64url"); }

function encryptionKey(masterKey: string): Buffer {
  if (!masterKey || masterKey.length < 32) throw new Error("Webhook encryption key is not configured.");
  return createHash("sha256").update("pactora:workflow-webhook-secret:v1:", "utf8").update(masterKey, "utf8").digest();
}

export function encryptWebhookSecret(secret: string, masterKey: string): EncryptedWebhookSecret {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(masterKey), iv);
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return { secret_ciphertext: ciphertext.toString("base64"), secret_iv: iv.toString("hex"), secret_tag: cipher.getAuthTag().toString("hex") };
}

export function decryptWebhookSecret(encrypted: EncryptedWebhookSecret, masterKey: string): string {
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(masterKey), Buffer.from(encrypted.secret_iv, "hex"));
  decipher.setAuthTag(Buffer.from(encrypted.secret_tag, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(encrypted.secret_ciphertext, "base64")), decipher.final()]).toString("utf8");
}

export function signWebhookPayload(secret: string, timestamp: string, rawBody: string): string {
  return createHmac("sha256", secret).update(timestamp + "." + rawBody, "utf8").digest("hex");
}

export function verifyWebhookSignature(secret: string, timestamp: string, rawBody: string, supplied: string): boolean {
  if (!secret || !/^v1=[0-9a-f]{64}$/i.test(supplied)) return false;
  const expected = Buffer.from("v1=" + signWebhookPayload(secret, timestamp, rawBody), "utf8");
  const actual = Buffer.from(supplied, "utf8");
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
