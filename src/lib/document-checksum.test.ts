import { describe, expect, it } from "vitest";
import { sha256Hex } from "./document-checksum";

describe("document SHA-256 integrity", () => {
  it("hashes the exact byte sequence using lowercase hexadecimal", () => {
    expect(sha256Hex(new TextEncoder().encode("abc"))).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad",
    );
  });

  it("distinguishes byte changes", () => {
    expect(sha256Hex(new TextEncoder().encode("document-v1"))).not.toBe(
      sha256Hex(new TextEncoder().encode("document-v2")),
    );
  });
});
