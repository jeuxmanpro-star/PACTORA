import { describe, expect, it } from "vitest";
import { createReceiptShareToken, hashReceiptShareToken, isReceiptShareToken } from "./receipt-share-token";

describe("receipt share tokens", () => {
  it("generates cryptographically random URL-safe 256-bit tokens", () => {
    const first = createReceiptShareToken();
    const second = createReceiptShareToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
    expect(isReceiptShareToken(first)).toBe(true);
  });

  it("stores only a deterministic SHA-256 digest, never the bearer token", () => {
    const token = createReceiptShareToken();
    const digest = hashReceiptShareToken(token);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(digest).toBe(hashReceiptShareToken(token));
    expect(digest).not.toContain(token);
  });

  it("rejects malformed and non URL-safe token inputs", () => {
    for (const token of ["", "short", "a".repeat(42), "a".repeat(44), "a".repeat(42) + "+"]) {
      expect(isReceiptShareToken(token)).toBe(false);
      expect(() => hashReceiptShareToken(token)).toThrow("Invalid receipt share token.");
    }
  });
});
