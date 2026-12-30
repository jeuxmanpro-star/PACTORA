import { createHash } from "node:crypto";
import { deflateRawSync, inflateRawSync } from "node:zlib";

export const PACT_LIMITS = {
  compressedBytes: 50 * 1024 * 1024,
  uncompressedBytes: 100 * 1024 * 1024,
  entries: 201,
  assetBytes: 10 * 1024 * 1024,
  manifestBytes: 5 * 1024 * 1024,
  pages: 100,
  elements: 5000,
} as const;

export type PactAsset = {
  path: string;
  mediaType: "image/png" | "image/jpeg" | "image/webp";
  sizeBytes: number;
  sha256: string;
};

export type PactManifest = {
  format: "pactora.document";
  formatVersion: 1;
  createdAt: string;
  producer: { name: "PACTORA"; version: string };
  document: {
    id: string;
    title: string;
    kind: string;
    locale: string;
    currency?: string;
    pages: Array<{ id: string; widthPt: number; heightPt: number; orientation: "portrait" | "landscape"; background?: string }>;
    elements: Array<Record<string, unknown>>;
    metadata?: Record<string, unknown>;
  };
  assets: PactAsset[];
  metadata?: Record<string, unknown>;
};

export type PactPackage = {
  manifest: PactManifest;
  assets: Map<string, Uint8Array>;
  warnings: string[];
};

export class PactFormatError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PactFormatError";
  }
}

const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });
const crcTable = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = (c & 1) ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = crcTable[(crc ^ byte) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

function fail(message: string): never {
  throw new PactFormatError(message);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function safePath(path: string): string {
  if (
    !path ||
    path.includes("\0") ||
    path.includes("\\") ||
    path.startsWith("/") ||
    /^[A-Za-z]:/.test(path) ||
    path.normalize("NFC") !== path ||
    /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(path) ||
    encoder.encode(path).byteLength > 240
  ) {
    fail("Chemin d’archive interdit ou non canonique.");
  }
  const parts = path.split("/");
  if (parts.some((part) => !part || part === "." || part === ".." || encoder.encode(part).byteLength > 100)) {
    fail("Chemin d’archive non normalisé.");
  }
  if (parts.length > 8) fail("Chemin d’archive trop profond.");
  if (parts[0] !== "assets" && path !== "manifest.json") fail("Entrée hors du périmètre autorisé.");
  if (path !== "manifest.json" && !path.startsWith("assets/")) fail("Chemin de ressource invalide.");
  return path;
}

function verifyMedia(bytes: Uint8Array, mediaType: PactAsset["mediaType"]): boolean {
  if (mediaType === "image/png") {
    return bytes.length >= 8 && [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => bytes[i] === v);
  }
  if (mediaType === "image/jpeg") return bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mediaType === "image/webp") {
    return bytes.length >= 12 && decoder.decode(bytes.subarray(0, 4)) === "RIFF" && decoder.decode(bytes.subarray(8, 12)) === "WEBP";
  }
  return false;
}

function validateManifest(value: unknown): asserts value is PactManifest {
  if (!isRecord(value)) fail("Manifeste invalide.");
  if (value.format !== "pactora.document" || value.formatVersion !== 1) fail("Version de format .pact non prise en charge.");
  if (typeof value.createdAt !== "string" || !Number.isFinite(Date.parse(value.createdAt))) fail("Date de création invalide.");
  if (!isRecord(value.producer) || value.producer.name !== "PACTORA" || typeof value.producer.version !== "string" || !value.producer.version) fail("Producteur invalide.");
  if (!isRecord(value.document)) fail("Document absent du manifeste.");
  const doc = value.document;
  if (typeof doc.id !== "string" || !/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(doc.id)) fail("Identifiant de document invalide.");
  if (typeof doc.title !== "string" || !doc.title.trim() || doc.title.length > 240) fail("Titre de document invalide.");
  const kinds = ["invoice", "receipt", "quote", "purchase_order", "delivery_note", "deposit_slip", "voucher", "coupon", "letter", "certificate", "report", "template", "custom"];
  if (typeof doc.kind !== "string" || !kinds.includes(doc.kind)) fail("Type de document invalide.");
  if (typeof doc.locale !== "string" || doc.locale.length < 2 || doc.locale.length > 35) fail("Langue du document invalide.");
  if (!Array.isArray(doc.pages) || doc.pages.length < 1 || doc.pages.length > PACT_LIMITS.pages) fail("Nombre de pages invalide.");
  const pages = doc.pages as Array<{ id: string; widthPt: number; heightPt: number; orientation: string; [key: string]: unknown }>;
  const pageIds = new Set<string>();
  for (const page of pages) {
    if (!isRecord(page) || typeof page.id !== "string" || pageIds.has(page.id)) fail("Page invalide ou identifiant dupliqué.");
    pageIds.add(page.id);
    const widthValue: unknown = page.widthPt;
    const heightValue: unknown = page.heightPt;
    if (
      typeof widthValue !== "number" ||
      !Number.isFinite(widthValue) ||
      widthValue <= 0 ||
      widthValue > 14400 ||
      typeof heightValue !== "number" ||
      !Number.isFinite(heightValue) ||
      heightValue <= 0 ||
      heightValue > 14400
    ) {
      fail("Dimensions de page invalides.");
    }
    const widthPt = widthValue as number;
    const heightPt = heightValue as number;
    if (page.orientation !== "portrait" && page.orientation !== "landscape") fail("Orientation de page invalide.");
    if (page.orientation === "portrait" && widthPt > heightPt) fail("Dimensions incompatibles avec l’orientation portrait.");
    if (page.orientation === "landscape" && heightPt > widthPt) fail("Dimensions incompatibles avec l’orientation paysage.");
    if (page.background !== undefined && (typeof page.background !== "string" || !/^#[0-9a-f]{6}$/i.test(page.background))) fail("Couleur de fond de page invalide.");
  }
  if (!Array.isArray(doc.elements) || doc.elements.length > PACT_LIMITS.elements) fail("Nombre d’éléments invalide.");
  const elements = doc.elements as Array<Record<string, unknown>>;
  const elementIds = new Set<string>();
  for (const element of elements) {
    if (!isRecord(element) || typeof element.id !== "string" || elementIds.has(element.id)) fail("Élément invalide ou identifiant dupliqué.");
    elementIds.add(element.id);
    if (typeof element.pageId !== "string" || !pageIds.has(element.pageId)) fail("Référence de page inconnue.");
    if (!["text", "image", "shape", "stamp", "table"].includes(String(element.kind))) fail("Type d’élément non pris en charge.");
    for (const key of ["x", "y", "width", "height", "rotation", "zIndex"]) {
      if (typeof element[key] !== "number" || !Number.isFinite(element[key] as number)) fail("Coordonnée ou dimension invalide.");
    }
    if ((element.x as number) < 0 || (element.y as number) < 0 || (element.width as number) <= 0 || (element.height as number) <= 0) fail("Position ou dimensions d’élément invalides.");
    const page = doc.pages.find((candidate) => candidate.id === element.pageId)!;
    if ((element.x as number) + (element.width as number) > page.widthPt || (element.y as number) + (element.height as number) > page.heightPt) fail("Un élément dépasse les limites de sa page.");
    if (Math.abs(element.rotation as number) > 36000) fail("Rotation d’élément hors limites.");
    if (element.kind === "text" && typeof element.text === "string" && element.text.length > 100000) fail("Texte d’élément trop volumineux.");
    if (element.kind === "table" && Array.isArray(element.rows) && element.rows.length > 1000) fail("Tableau trop volumineux.");
    if (["image", "stamp"].includes(String(element.kind)) && typeof element.assetPath !== "string") fail("Ressource d’image manquante.");
    if (element.kind === "text" && typeof element.text !== "string") fail("Texte manquant.");
    if (element.kind === "shape" && !["rectangle", "ellipse", "line"].includes(String(element.shape))) fail("Forme invalide.");
    if (element.kind === "table" && !Array.isArray(element.rows)) fail("Tableau invalide.");
  }
  if (!Array.isArray(value.assets) || value.assets.length > 200) fail("Liste de ressources invalide.");
  const assetPaths = new Set<string>();
  for (const asset of value.assets) {
    if (!isRecord(asset) || typeof asset.path !== "string") fail("Ressource invalide.");
    safePath(asset.path);
    if (!asset.path.startsWith("assets/") || assetPaths.has(asset.path)) fail("Chemin de ressource dupliqué ou invalide.");
    assetPaths.add(asset.path);
    if (!["image/png", "image/jpeg", "image/webp"].includes(String(asset.mediaType))) fail("Type de ressource interdit.");
    if (!Number.isInteger(asset.sizeBytes) || (asset.sizeBytes as number) < 1 || (asset.sizeBytes as number) > PACT_LIMITS.assetBytes) fail("Taille de ressource invalide.");
    if (typeof asset.sha256 !== "string" || !/^[a-f0-9]{64}$/.test(asset.sha256)) fail("Empreinte de ressource invalide.");
  }
  for (const element of elements) {
    if ((element.kind === "image" || element.kind === "stamp") && !assetPaths.has(String(element.assetPath))) fail("Une ressource référencée est absente.");
  }
}

type ZipEntry = { name: string; bytes: Uint8Array };

function readZip(input: Uint8Array): ZipEntry[] {
  if (input.length > PACT_LIMITS.compressedBytes) fail("Le paquet dépasse 50 Mio.");
  if (input.length < 22) fail("Archive ZIP tronquée.");
  const view = new DataView(input.buffer, input.byteOffset, input.byteLength);
  let eocd = -1;
  const start = Math.max(0, input.length - 22 - 65535);
  for (let i = input.length - 22; i >= start; i--) {
    if (view.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) fail("Répertoire ZIP introuvable.");
  const disk = view.getUint16(eocd + 4, true);
  const centralDisk = view.getUint16(eocd + 6, true);
  const diskEntries = view.getUint16(eocd + 8, true);
  const totalEntries = view.getUint16(eocd + 10, true);
  const centralSize = view.getUint32(eocd + 12, true);
  const centralOffset = view.getUint32(eocd + 16, true);
  const commentLength = view.getUint16(eocd + 20, true);
  if (disk || centralDisk || diskEntries !== totalEntries || totalEntries > PACT_LIMITS.entries) fail("Archive multi-volume ou nombre d’entrées interdit.");
  if (eocd + 22 + commentLength !== input.length || centralOffset + centralSize !== eocd) fail("Structure ZIP invalide ou ZIP64 non pris en charge.");
  const entries: ZipEntry[] = [];
  const names = new Set<string>();
  const localRanges: Array<{ start: number; end: number }> = [];
  let cursor = centralOffset;
  let totalOutput = 0;
  for (let i = 0; i < totalEntries; i++) {
    if (cursor + 46 > eocd || view.getUint32(cursor, true) !== 0x02014b50) fail("Entrée de répertoire ZIP invalide.");
    const madeBy = view.getUint16(cursor + 4, true);
    const flags = view.getUint16(cursor + 8, true);
    const method = view.getUint16(cursor + 10, true);
    const crc = view.getUint32(cursor + 16, true);
    const compressedSize = view.getUint32(cursor + 20, true);
    const uncompressedSize = view.getUint32(cursor + 24, true);
    const nameLength = view.getUint16(cursor + 28, true);
    const extraLength = view.getUint16(cursor + 30, true);
    const entryComment = view.getUint16(cursor + 32, true);
    const diskStart = view.getUint16(cursor + 34, true);
    const external = view.getUint32(cursor + 38, true);
    const localOffset = view.getUint32(cursor + 42, true);
    const end = cursor + 46 + nameLength + extraLength + entryComment;
    if (end > eocd || flags !== 0x800 || ![0, 8].includes(method) || diskStart !== 0) fail("Options, encodage ou compression ZIP interdits.");
    if (compressedSize === 0xffffffff || uncompressedSize === 0xffffffff || localOffset === 0xffffffff) fail("ZIP64 non pris en charge.");
    const name = decoder.decode(input.subarray(cursor + 46, cursor + 46 + nameLength));
    safePath(name);
    if (names.has(name)) fail("Entrée ZIP dupliquée.");
    names.add(name);
    const host = madeBy >>> 8;
    const unixMode = external >>> 16;
    if (host === 3 && (unixMode & 0xf000) === 0xa000) fail("Les liens symboliques sont interdits.");
    if (name.endsWith("/") || (name === "manifest.json" ? uncompressedSize > PACT_LIMITS.manifestBytes : uncompressedSize > PACT_LIMITS.assetBytes)) fail("Entrée de taille ou de type interdit.");
    totalOutput += uncompressedSize;
    if (totalOutput > PACT_LIMITS.uncompressedBytes) fail("Le contenu décompressé dépasse 100 Mio.");
    if (compressedSize > 0 && uncompressedSize / compressedSize > 200) fail("Ratio de compression suspect.");
    if (localOffset + 30 > centralOffset || view.getUint32(localOffset, true) !== 0x04034b50) fail("En-tête ZIP local invalide.");
    const localFlags = view.getUint16(localOffset + 6, true);
    const localMethod = view.getUint16(localOffset + 8, true);
    const localNameLength = view.getUint16(localOffset + 26, true);
    const localExtraLength = view.getUint16(localOffset + 28, true);
    const localHeaderEnd = localOffset + 30 + localNameLength + localExtraLength;
    if (localHeaderEnd > centralOffset) fail("En-tête ZIP local tronqué.");
    const localName = decoder.decode(input.subarray(localOffset + 30, localOffset + 30 + localNameLength));
    const localCrc = view.getUint32(localOffset + 14, true);
    const localCompressedSize = view.getUint32(localOffset + 18, true);
    const localUncompressedSize = view.getUint32(localOffset + 22, true);
    if (
      localFlags !== flags ||
      localMethod !== method ||
      localName !== name ||
      localCrc !== crc ||
      localCompressedSize !== compressedSize ||
      localUncompressedSize !== uncompressedSize
    ) fail("En-têtes ZIP locaux et répertoire central incohérents.");
    const dataStart = localHeaderEnd;
    const dataEnd = dataStart + compressedSize;
    if (dataEnd > centralOffset) fail("Données ZIP tronquées.");
    const recordRange = { start: localOffset, end: dataEnd };
    if (localRanges.some((range) => recordRange.start < range.end && recordRange.end > range.start)) {
      fail("Enregistrements ZIP locaux chevauchants ou réutilisés.");
    }
    localRanges.push(recordRange);
    const compressed = input.subarray(dataStart, dataEnd);
    let bytes: Uint8Array;
    try { bytes = method === 0 ? new Uint8Array(compressed) : new Uint8Array(inflateRawSync(compressed, { maxOutputLength: PACT_LIMITS.uncompressedBytes })); }
    catch { fail("Données ZIP impossibles à décompresser."); }
    if (bytes.length !== uncompressedSize || crc32(bytes) !== crc) fail("Contrôle d’intégrité ZIP invalide.");
    entries.push({ name, bytes });
    cursor = end;
  }
  if (cursor !== centralOffset + centralSize) fail("Répertoire ZIP incohérent.");
  return entries;
}


function assertNoDuplicateJsonKeys(source: string): void {
  let index = 0;
  const whitespace = () => { while (index < source.length && /\s/.test(source[index])) index++; };
  const readString = (): string => {
    const start = index++;
    while (index < source.length) {
      const char = source[index++];
      if (char === "\\") { index++; continue; }
      if (char === '"') return JSON.parse(source.slice(start, index)) as string;
    }
    fail("Chaîne JSON incomplète.");
  };
  const readValue = (depth: number): void => {
    if (depth > 32) fail("Manifeste trop profondément imbriqué.");
    whitespace();
    const char = source[index];
    if (char === '"') { readString(); return; }
    if (char === "{") {
      index++;
      whitespace();
      const keys = new Set<string>();
      if (source[index] === "}") { index++; return; }
      while (index < source.length) {
        whitespace();
        if (source[index] !== '"') fail("Clé JSON invalide.");
        const key = readString();
        if (keys.has(key)) fail("Clé JSON dupliquée : " + key);
        keys.add(key);
        whitespace();
        if (source[index++] !== ":") fail("Séparateur JSON manquant.");
        readValue(depth + 1);
        whitespace();
        const delimiter = source[index++];
        if (delimiter === "}") return;
        if (delimiter !== ",") fail("Séparateur JSON invalide.");
      }
      fail("Objet JSON incomplet.");
    }
    if (char === "[") {
      index++;
      whitespace();
      if (source[index] === "]") { index++; return; }
      while (index < source.length) {
        readValue(depth + 1);
        whitespace();
        const delimiter = source[index++];
        if (delimiter === "]") return;
        if (delimiter !== ",") fail("Séparateur JSON invalide.");
      }
      fail("Tableau JSON incomplet.");
    }
    const start = index;
    while (index < source.length && !/[\s,\]}]/.test(source[index])) index++;
    if (start === index) fail("Valeur JSON invalide.");
  };
  readValue(0);
  whitespace();
  if (index !== source.length) fail("Contenu superflu après le manifeste.");
}

export function importPactPackage(input: Uint8Array): PactPackage {
  const entries = readZip(input);
  const files = new Map(entries.map((entry) => [entry.name, entry.bytes]));
  const manifestBytes = files.get("manifest.json");
  if (!manifestBytes || manifestBytes.length > PACT_LIMITS.manifestBytes) fail("Manifeste absent ou trop volumineux.");
  let parsed: unknown;
  try {
    const source = decoder.decode(manifestBytes);
    assertNoDuplicateJsonKeys(source);
    parsed = JSON.parse(source);
  } catch (error) {
    if (error instanceof PactFormatError) throw error;
    fail("Le manifeste JSON est invalide ou n’est pas en UTF-8.");
  }
  validateManifest(parsed);
  const assets = new Map<string, Uint8Array>();
  const referencedPaths = new Set(
    parsed.document.elements
      .filter((element) => element.kind === "image" || element.kind === "stamp")
      .map((element) => String(element.assetPath)),
  );
  const warnings: string[] = [];
  for (const asset of parsed.assets) {
    const bytes = files.get(asset.path);
    if (!bytes) fail("Ressource déclarée absente de l’archive.");
    if (bytes.length !== asset.sizeBytes || sha256(bytes) !== asset.sha256) fail("Empreinte ou taille de ressource incorrecte.");
    if (!verifyMedia(bytes, asset.mediaType)) fail("Le contenu d’une ressource ne correspond pas à son type déclaré.");
    if (!referencedPaths.has(asset.path)) {
      warnings.push("Ressource non référencée ignorée : " + asset.path);
      continue;
    }
    assets.set(asset.path, bytes);
  }
  for (const entry of entries) {
    if (entry.name !== "manifest.json" && !parsed.assets.some((asset) => asset.path === entry.name)) {
      warnings.push("Ressource non déclarée ignorée : " + entry.name);
    }
  }
  return { manifest: parsed, assets, warnings };
}

function put16(out: Uint8Array, offset: number, value: number) { new DataView(out.buffer).setUint16(offset, value, true); }
function put32(out: Uint8Array, offset: number, value: number) { new DataView(out.buffer).setUint32(offset, value >>> 0, true); }

export function exportPactPackage(manifestInput: PactManifest, assetsInput: Map<string, Uint8Array>): Uint8Array {
  // Validate caller-supplied paths before rebuilding the canonical asset list.
  // Otherwise an unsafe stale manifest path could be silently discarded.
  for (const asset of manifestInput.assets) {
    if (!isRecord(asset) || typeof asset.path !== "string") fail("Ressource invalide.");
    safePath(asset.path);
  }
  const assets: PactAsset[] = [];
  let totalAssetBytes = 0;
  for (const [path, bytes] of assetsInput) {
    totalAssetBytes += bytes.length;
    if (totalAssetBytes > PACT_LIMITS.uncompressedBytes) fail("Les ressources dépassent 100 Mio.");
    safePath(path);
    if (!path.startsWith("assets/") || bytes.length < 1 || bytes.length > PACT_LIMITS.assetBytes) fail("Ressource d’export invalide.");
    const mediaType = bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50 ? "image/png" : bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.length >= 12 && bytes[8] === 0x57 && bytes[9] === 0x45 && bytes[10] === 0x42 && bytes[11] === 0x50 ? "image/webp" : null;
    if (!mediaType || !verifyMedia(bytes, mediaType)) fail("Format d’image non pris en charge pour l’export.");
    assets.push({ path, mediaType, sizeBytes: bytes.length, sha256: sha256(bytes) });
  }
  const manifest: PactManifest = { ...manifestInput, assets: assets.sort((a, b) => a.path.localeCompare(b.path)) };
  validateManifest(manifest);
  const manifestBytes = encoder.encode(JSON.stringify(manifest));
  if (manifestBytes.length > PACT_LIMITS.manifestBytes) fail("Manifeste trop volumineux.");
  const entries: ZipEntry[] = [{ name: "manifest.json", bytes: manifestBytes }, ...assets.map((asset) => ({ name: asset.path, bytes: assetsInput.get(asset.path)! }))];
  if (entries.length > PACT_LIMITS.entries) fail("Trop de ressources.");
  const locals: Uint8Array[] = [];
  const centrals: Uint8Array[] = [];
  let offset = 0;
  for (const entry of entries) {
    const name = encoder.encode(entry.name);
    const compressed = deflateRawSync(entry.bytes, { level: 6 });
    const method = compressed.length < entry.bytes.length ? 8 : 0;
    const data = method === 8 ? compressed : entry.bytes;
    const crc = crc32(entry.bytes);
    const local = new Uint8Array(30 + name.length + data.length);
    put32(local, 0, 0x04034b50); put16(local, 4, 20); put16(local, 6, 0x800); put16(local, 8, method);
    put16(local, 10, 0); put16(local, 12, 33); put32(local, 14, crc); put32(local, 18, data.length); put32(local, 22, entry.bytes.length);
    put16(local, 26, name.length); put16(local, 28, 0); local.set(name, 30); local.set(data, 30 + name.length);
    locals.push(local);
    const central = new Uint8Array(46 + name.length);
    put32(central, 0, 0x02014b50); put16(central, 4, 0x0314); put16(central, 6, 20); put16(central, 8, 0x800); put16(central, 10, method);
    put16(central, 12, 0); put16(central, 14, 33); put32(central, 16, crc); put32(central, 20, data.length); put32(central, 24, entry.bytes.length);
    put16(central, 28, name.length); put16(central, 30, 0); put16(central, 32, 0); put16(central, 34, 0); put32(central, 38, 0); put32(central, 42, offset);
    central.set(name, 46); centrals.push(central); offset += local.length;
  }
  const centralSize = centrals.reduce((sum, item) => sum + item.length, 0);
  const end = new Uint8Array(22);
  put32(end, 0, 0x06054b50); put16(end, 4, 0); put16(end, 6, 0); put16(end, 8, entries.length); put16(end, 10, entries.length);
  put32(end, 12, centralSize); put32(end, 16, offset); put16(end, 20, 0);
  const output = new Uint8Array(offset + centralSize + end.length);
  let cursor = 0;
  for (const part of locals) { output.set(part, cursor); cursor += part.length; }
  for (const part of centrals) { output.set(part, cursor); cursor += part.length; }
  output.set(end, cursor);
  if (output.length > PACT_LIMITS.compressedBytes) fail("Paquet exporté trop volumineux.");
  return output;
}
