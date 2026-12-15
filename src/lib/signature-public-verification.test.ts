import { describe, expect, it } from "vitest";
import {
  createPublicVerificationToken,
  hashPublicVerificationToken,
  isPublicVerificationToken,
  isSha256Digest,
} from "./signature-public-verification";

describe("public signature verification tokens", () => {
  it("creates high-entropy URL-safe tokens and stores only deterministic SHA-256 digests", () => {
    const first = createPublicVerificationToken();
    const second = createPublicVerificationToken();
    expect(isPublicVerificationToken(first)).toBe(true);
    expect(first).not.toBe(second);
    expect(hashPublicVerificationToken(first)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashPublicVerificationToken(first)).toBe(hashPublicVerificationToken(first));
  });

  it("rejects malformed bearer tokens before database lookup", () => {
    for (const token of ["", "abc", "a".repeat(42), "a".repeat(44), "bad/token"]) {
      expect(isPublicVerificationToken(token)).toBe(false);
      expect(() => hashPublicVerificationToken(token)).toThrow(/malformed/);
    }
  });

  it("accepts only lowercase SHA-256 hex digests", () => {
    expect(isSha256Digest("a".repeat(64))).toBe(true);
    expect(isSha256Digest("A".repeat(64))).toBe(false);
    expect(isSha256Digest("a".repeat(63))).toBe(false);
  });
});
