import { createHash } from "node:crypto";

/** Return a lowercase SHA-256 digest for the exact uploaded file bytes. */
export function sha256Hex(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}
