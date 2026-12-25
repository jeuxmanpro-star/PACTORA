import { createHash, randomBytes } from "node:crypto";

const TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

export function createSupplierRfqToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashSupplierRfqToken(token: string): string {
  if (!TOKEN_PATTERN.test(token)) throw new Error("Invalid supplier RFQ token.");
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isSupplierRfqToken(token: string): boolean {
  return TOKEN_PATTERN.test(token);
}
