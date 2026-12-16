import { describe, expect, it } from "vitest";
import { documentIntegrityMatches } from "./document-integrity";

describe("document integrity comparison", () => {
  const digest = "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad";

  it("accepts an exact registered SHA-256 digest", () => {
    expect(documentIntegrityMatches(digest, digest)).toBe(true);
  });

  it("rejects altered bytes", () => {
    expect(documentIntegrityMatches("0".repeat(64), digest)).toBe(false);
  });

  it("fails closed for absent or malformed historical digests", () => {
    expect(documentIntegrityMatches(digest, null)).toBe(false);
    expect(documentIntegrityMatches(digest, "not-a-digest")).toBe(false);
  });
});
