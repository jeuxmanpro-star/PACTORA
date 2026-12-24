import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

function encryptionKey(): Buffer {
  const encoded = process.env.WEBHOOK_ENCRYPTION_KEY || "";
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("WEBHOOK_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function encryptWebhookSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map(part => part.toString("base64url")).join(".");
}

export function decryptWebhookSecret(value: string): string {
  const [ivPart, tagPart, encryptedPart, extra] = value.split(".");
  if (!ivPart || !tagPart || !encryptedPart || extra) throw new Error("Invalid encrypted webhook secret.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedPart, "base64url")), decipher.final(),
  ]).toString("utf8");
}

export function encryptWebhookSecretParts(secret: string): {
  secret_ciphertext: string; secret_iv: string; secret_tag: string;
} {
  const [iv, tag, ciphertext] = encryptWebhookSecret(secret).split(".");
  return { secret_ciphertext: ciphertext, secret_iv: iv, secret_tag: tag };
}

export function decryptWebhookSecretParts(parts: {
  secret_ciphertext: string; secret_iv: string; secret_tag: string;
}): string {
  return decryptWebhookSecret([parts.secret_iv, parts.secret_tag, parts.secret_ciphertext].join("."));
}
