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
  return {
    secret_ciphertext: Buffer.from(ciphertext, "base64url").toString("base64"),
    secret_iv: Buffer.from(iv, "base64url").toString("hex"),
    secret_tag: Buffer.from(tag, "base64url").toString("hex"),
  };
}

export function decryptWebhookSecretParts(parts: {
  secret_ciphertext: string; secret_iv: string; secret_tag: string;
}): string {
  return decryptWebhookSecret([
    Buffer.from(parts.secret_iv, "hex").toString("base64url"),
    Buffer.from(parts.secret_tag, "hex").toString("base64url"),
    Buffer.from(parts.secret_ciphertext, "base64").toString("base64url"),
  ].join("."));
}
