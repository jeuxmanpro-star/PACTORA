import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";

export type PersonalVaultArchiveEntry = {
  path: string;
  bytes: Uint8Array;
};

const UTF8_FLAG = 0x0800;
const MAX_ENTRIES = 1_010;
const MAX_UNCOMPRESSED_BYTES = 100 * 1024 * 1024;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function validateArchivePath(path: string): void {
  if (!path || path.startsWith("/") || path.includes("\\") ||
      path.split("/").some((part) => !part || part === "." || part === "..") ||
      /[\u0000-\u001f\u007f]/.test(path)) {
    throw new Error("Unsafe archive entry path");
  }
}

function dosDateTime(date: Date): { date: number; time: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    date: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | Math.floor(date.getSeconds() / 2),
  };
}

/** Build a bounded UTF-8 ZIP archive using only Node's built-in compression. */
export function createPersonalVaultZip(entries: PersonalVaultArchiveEntry[], createdAt = new Date()): Uint8Array {
  if (entries.length === 0 || entries.length > MAX_ENTRIES) {
    throw new Error("Archive entry count is outside the supported range");
  }

  const seen = new Set<string>();
  let totalBytes = 0;
  for (const entry of entries) {
    validateArchivePath(entry.path);
    if (seen.has(entry.path)) throw new Error("Duplicate archive entry path");
    seen.add(entry.path);
    totalBytes += entry.bytes.byteLength;
    if (totalBytes > MAX_UNCOMPRESSED_BYTES) throw new Error("Archive exceeds the 100 MiB export limit");
  }

  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const centralParts: Uint8Array[] = [];
  let localOffset = 0;
  const stamp = dosDateTime(createdAt);

  for (const entry of entries) {
    const name = encoder.encode(entry.path);
    const compressed = deflateRawSync(entry.bytes, { level: 6 });
    const checksum = crc32(entry.bytes);
    const local = new Uint8Array(30 + name.length);
    const localView = new DataView(local.buffer);
    localView.setUint32(0, 0x04034b50, true);
    localView.setUint16(4, 20, true);
    localView.setUint16(6, UTF8_FLAG, true);
    localView.setUint16(8, 8, true);
    localView.setUint16(10, stamp.time, true);
    localView.setUint16(12, stamp.date, true);
    localView.setUint32(14, checksum, true);
    localView.setUint32(18, compressed.byteLength, true);
    localView.setUint32(22, entry.bytes.byteLength, true);
    localView.setUint16(26, name.length, true);
    localView.setUint16(28, 0, true);
    local.set(name, 30);
    localParts.push(local, compressed);

    const central = new Uint8Array(46 + name.length);
    const centralView = new DataView(central.buffer);
    centralView.setUint32(0, 0x02014b50, true);
    centralView.setUint16(4, 20, true);
    centralView.setUint16(6, 20, true);
    centralView.setUint16(8, UTF8_FLAG, true);
    centralView.setUint16(10, 8, true);
    centralView.setUint16(12, stamp.time, true);
    centralView.setUint16(14, stamp.date, true);
    centralView.setUint32(16, checksum, true);
    centralView.setUint32(20, compressed.byteLength, true);
    centralView.setUint32(24, entry.bytes.byteLength, true);
    centralView.setUint16(28, name.length, true);
    centralView.setUint16(30, 0, true);
    centralView.setUint16(32, 0, true);
    centralView.setUint16(34, 0, true);
    centralView.setUint16(36, 0, true);
    centralView.setUint32(38, 0, true);
    centralView.setUint32(42, localOffset, true);
    central.set(name, 46);
    centralParts.push(central);
    localOffset += local.byteLength + compressed.byteLength;
  }

  const centralSize = centralParts.reduce((sum, part) => sum + part.byteLength, 0);
  const end = new Uint8Array(22);
  const endView = new DataView(end.buffer);
  endView.setUint32(0, 0x06054b50, true);
  endView.setUint16(4, 0, true);
  endView.setUint16(6, 0, true);
  endView.setUint16(8, entries.length, true);
  endView.setUint16(10, entries.length, true);
  endView.setUint32(12, centralSize, true);
  endView.setUint32(16, localOffset, true);
  endView.setUint16(20, 0, true);

  const archive = new Uint8Array(localOffset + centralSize + end.byteLength);
  let offset = 0;
  for (const part of [...localParts, ...centralParts, end]) {
    archive.set(part, offset);
    offset += part.byteLength;
  }
  return archive;
}

export function sha256ArchiveEntry(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export function safeArchiveFilename(filename: string): string {
  const leaf = filename.split(/[\\/]/).pop() ?? "document";
  const safe = leaf.normalize("NFKC").replace(/[^\p{L}\p{N}._-]/gu, "_").replace(/^\.+/, "").slice(0, 120);
  return safe || "document";
}
