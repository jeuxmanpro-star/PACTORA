import { createHash, randomBytes } from "node:crypto";

const TOKEN_BYTES = 32;
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function createReceiptShareToken(): string {
  return randomBytes(TOKEN_BYTES).toString("base64url");
}

export function hashReceiptShareToken(token: string): string {
  if (!TOKEN_PATTERN.test(token)) {
    throw new Error("Invalid receipt share token.");
  }
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isReceiptShareToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}
