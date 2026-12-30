import { describe, expect, it } from "vitest";
import { createSupplierRfqToken, hashSupplierRfqToken, isSupplierRfqToken } from "./supplier-rfq-token";

describe("supplier RFQ invitation tokens", () => {
  it("creates distinct URL-safe 256-bit bearer tokens", () => {
    const first = createSupplierRfqToken();
    const second = createSupplierRfqToken();
    expect(first).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(second).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(first).not.toBe(second);
    expect(isSupplierRfqToken(first)).toBe(true);
  });

  it("hashes tokens deterministically to SHA-256 without storing the bearer value", () => {
    const token = createSupplierRfqToken();
    const digest = hashSupplierRfqToken(token);
    expect(digest).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSupplierRfqToken(token)).toBe(digest);
    expect(digest).not.toContain(token);
  });

  it("rejects malformed, short, long and non URL-safe inputs", () => {
    for (const token of ["", "short", "a".repeat(42), "a".repeat(44), "a".repeat(42) + "+"]) {
      expect(isSupplierRfqToken(token)).toBe(false);
      expect(() => hashSupplierRfqToken(token)).toThrow("Invalid supplier RFQ token.");
    }
  });
});
