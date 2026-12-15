import { createHash, randomBytes } from "node:crypto";

export function createPublicVerificationToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashPublicVerificationToken(token: string): string {
  if (!isPublicVerificationToken(token)) throw new Error("Malformed verification token.");
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isPublicVerificationToken(value: unknown): value is string {
  return typeof value === "string" && /^[A-Za-z0-9_-]{43}$/.test(value);
}
