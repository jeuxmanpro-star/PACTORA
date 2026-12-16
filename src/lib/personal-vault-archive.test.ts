import { inflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  createPersonalVaultZip,
  safeArchiveFilename,
  sha256ArchiveEntry,
} from "./personal-vault-archive";

describe("personal vault export archive", () => {
  it("creates a ZIP with local, central and end records", () => {
    const zip = createPersonalVaultZip([
      { path: "manifest.json", bytes: new TextEncoder().encode("{}") },
      { path: "documents/one.pdf", bytes: new Uint8Array([37, 80, 68, 70]) },
    ], new Date("2026-12-16T00:00:00.000Z"));
    const view = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
    expect(view.getUint32(0, true)).toBe(0x04034b50);
    expect(view.getUint32(zip.byteLength - 22, true)).toBe(0x06054b50);
    expect(new TextDecoder().decode(zip)).toContain("manifest.json");
    expect(new TextDecoder().decode(zip)).toContain("documents/one.pdf");
    const nameLength = view.getUint16(26, true);
    const extraLength = view.getUint16(28, true);
    const compressedLength = view.getUint32(18, true);
    const dataStart = 30 + nameLength + extraLength;
    const restored = inflateRawSync(zip.subarray(dataStart, dataStart + compressedLength));
    expect(Array.from(restored)).toEqual([123, 125]);
  });

  it("rejects traversal, absolute paths and duplicate entries", () => {
    expect(() => createPersonalVaultZip([{ path: "../secret.txt", bytes: new Uint8Array([1]) }])).toThrow();
    expect(() => createPersonalVaultZip([{ path: "/secret.txt", bytes: new Uint8Array([1]) }])).toThrow();
    expect(() => createPersonalVaultZip([
      { path: "same.txt", bytes: new Uint8Array([1]) },
      { path: "same.txt", bytes: new Uint8Array([2]) },
    ])).toThrow();
  });

  it("sanitizes filenames and returns stable SHA-256 hex digests", () => {
    expect(safeArchiveFilename("../../mon diplôme.pdf")).toBe("mon_diplôme.pdf");
    expect(safeArchiveFilename("..")).toBe("document");
    expect(sha256ArchiveEntry(new TextEncoder().encode("abc")))
      .toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
  });

  it("enforces the 100 MiB uncompressed archive limit", () => {
    expect(() => createPersonalVaultZip([
      { path: "large.bin", bytes: new Uint8Array(100 * 1024 * 1024 + 1) },
    ])).toThrow(/100 MiB/);
  });
});
