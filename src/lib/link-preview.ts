import { lookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import http from "node:http";
import https from "node:https";

const MAX_URL_LENGTH = 2048;
const MAX_HTML_BYTES = 512 * 1024;
const MAX_IMAGE_BYTES = 256 * 1024;
const REQUEST_TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 3;

const blockedIpv4 = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8],
  ["169.254.0.0", 16], ["172.16.0.0", 12], ["192.0.0.0", 24],
  ["192.0.2.0", 24], ["192.88.99.0", 24], ["192.168.0.0", 16],
  ["198.18.0.0", 15], ["198.51.100.0", 24], ["203.0.113.0", 24],
  ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blockedIpv4.addSubnet(network, prefix, "ipv4");

const publicIpv6 = new BlockList();
publicIpv6.addSubnet("2000::", 3, "ipv6");
const blockedIpv6 = new BlockList();
for (const [network, prefix] of [
  ["2001::", 23], ["2001:db8::", 32], ["2002::", 16], ["3fff::", 20], ["2620:4f:8000::", 48],
] as const) blockedIpv6.addSubnet(network, prefix, "ipv6");

export function secondsUntilNextUtcMidnight(now: Date = new Date()): number {
  const nextMidnight = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1);
  return Math.max(1, Math.ceil((nextMidnight - now.getTime()) / 1000));
}

export class LinkPreviewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LinkPreviewError";
  }
}

export function remainingRequestTime(deadline: number, now = Date.now()): number {
  const remaining = deadline - now;
  if (remaining <= 0) {
    throw new LinkPreviewError("Le délai global de prévisualisation est dépassé.");
  }
  return Math.max(1, remaining);
}

async function withRequestDeadline<T>(operation: Promise<T>, deadline: number): Promise<T> {
  const timeoutMs = remainingRequestTime(deadline);
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      operation,
      new Promise<T>((_, reject) => {
        timer = setTimeout(
          () => reject(new LinkPreviewError("La résolution réseau a dépassé le délai autorisé.")),
          timeoutMs,
        );
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type LinkPreviewMetadata = {
  requestedUrl: string;
  finalUrl: string;
  title: string;
  description: string;
  siteName: string;
  imageUrl: string | null;
};

export function isPublicIpAddress(address: string, family = isIP(address)): boolean {
  if (family === 4) return !blockedIpv4.check(address, "ipv4");
  if (family === 6) return publicIpv6.check(address, "ipv6") && !blockedIpv6.check(address, "ipv6");
  return false;
}

export function normalizePreviewUrl(value: string): URL {
  if (!value || value.length > MAX_URL_LENGTH) throw new LinkPreviewError("URL invalide.");
  let url: URL;
  try { url = new URL(value); } catch { throw new LinkPreviewError("URL invalide."); }
  if (!["http:", "https:"].includes(url.protocol)) throw new LinkPreviewError("Seuls les liens HTTP et HTTPS sont acceptés.");
  if (url.username || url.password) throw new LinkPreviewError("Les URL avec identifiants sont interdites.");
  if (url.port && !((url.protocol === "http:" && url.port === "80") || (url.protocol === "https:" && url.port === "443"))) {
    throw new LinkPreviewError("Ce port réseau n'est pas autorisé.");
  }
  const hostname = url.hostname.toLowerCase().replace(/\.$/, "");
  const ipLiteral = hostname.startsWith("[") && hostname.endsWith("]") ? hostname.slice(1, -1) : hostname;
  if (!hostname || isIP(ipLiteral) !== 0 || hostname === "localhost"
    || hostname.endsWith(".localhost") || hostname.endsWith(".local")
    || hostname.endsWith(".internal") || hostname.endsWith(".test")
    || hostname.endsWith(".invalid") || hostname.endsWith(".example")
    || hostname.endsWith(".onion")) {
    throw new LinkPreviewError("Cette adresse ne peut pas être prévisualisée.");
  }
  url.hostname = hostname;
  url.hash = "";
  return url;
}

async function resolvePublicAddress(url: URL, deadline: number) {
  let records;
  try {
    records = await withRequestDeadline(
      lookup(url.hostname, { all: true, verbatim: true }),
      deadline,
    );
  } catch (error) {
    if (error instanceof LinkPreviewError) throw error;
    throw new LinkPreviewError("Le domaine ne peut pas être résolu.");
  }
  if (!records.length || records.some(record => !isPublicIpAddress(record.address, record.family))) {
    throw new LinkPreviewError("Le domaine pointe vers une adresse réseau non publique.");
  }
  return records[0];
}

type RemoteResponse = { status: number; location: string | null; contentType: string; body: Buffer };

function requestOnce(
  url: URL,
  address: { address: string; family: number },
  maxBytes: number,
  timeoutMs: number,
): Promise<RemoteResponse> {
  return new Promise((resolve, reject) => {
    const transport = url.protocol === "https:" ? https : http;
    let settled = false;

    const finishError = (error: Error) => {
      if (settled) return;
      settled = true;
      if (totalTimeout) clearTimeout(totalTimeout);
      reject(error);
    };
    const request = transport.request({
      protocol: url.protocol,
      hostname: url.hostname,
      port: url.port || undefined,
      path: url.pathname + url.search,
      method: "GET",
      headers: {
        "user-agent": "PACTORA-LinkPreview/1.0",
        accept: "text/html,application/xhtml+xml,image/avif,image/webp,image/png,image/jpeg",
        "accept-encoding": "identity",
        range: "bytes=0-" + String(maxBytes - 1),
      },

      lookup: (_hostname, _options, callback) => callback(null, address.address, address.family),
    }, response => {
      const status = response.statusCode ?? 0;
      const location = response.headers.location ?? null;
      const contentType = String(response.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
      if ([301, 302, 303, 307, 308].includes(status)) {
        // Redirect bodies are irrelevant; close the socket instead of draining an untrusted stream.
        response.destroy();
        if (settled) return;
        settled = true;
        if (totalTimeout) clearTimeout(totalTimeout);
        resolve({ status, location, contentType, body: Buffer.alloc(0) });
        return;
      }
      if (status !== 200 && status !== 206) {
        // Rejected response bodies are never consumed; terminate them immediately.
        response.destroy();
        finishError(new LinkPreviewError("Le site distant n'a pas fourni de contenu exploitable."));
        return;
      }
      const declaredLength = Number(response.headers["content-length"] ?? 0);
      if (declaredLength > maxBytes) {
        response.destroy();
        finishError(new LinkPreviewError("Le contenu distant dépasse la taille autorisée."));
        return;
      }
      const chunks: Buffer[] = [];
      let total = 0;
      response.on("data", (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        total += buffer.length;
        if (total > maxBytes) {
          response.destroy();
          request.destroy();
          finishError(new LinkPreviewError("Le contenu distant dépasse la taille autorisée."));
          return;
        }
        chunks.push(buffer);
      });
      response.on("end", () => {
        if (settled) return;
        settled = true;
        if (totalTimeout) clearTimeout(totalTimeout);
        resolve({ status, location: null, contentType, body: Buffer.concat(chunks) });
      });
      response.on("error", finishError);
    });
    // Enforce a wall-clock deadline, not only an inactivity timeout: a remote
    // server must not keep this request alive indefinitely by trickling bytes.
    const totalTimeout = setTimeout(
      () => request.destroy(new LinkPreviewError("Le site distant a dépassé le délai autorisé.")),
      timeoutMs,
    );
    request.on("error", finishError);
    request.end();
  });
}

async function fetchRemote(urlValue: string, kind: "html" | "image"): Promise<{ url: URL; contentType: string; body: Buffer }> {
  // One wall-clock budget covers DNS, TCP/TLS, response streaming and every redirect.
  const deadline = Date.now() + REQUEST_TIMEOUT_MS;
  let current = normalizePreviewUrl(urlValue);
  const maxBytes = kind === "html" ? MAX_HTML_BYTES : MAX_IMAGE_BYTES;
  for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
    const address = await resolvePublicAddress(current, deadline);
    const response = await requestOnce(
      current,
      address,
      maxBytes,
      remainingRequestTime(deadline),
    );
    if (response.location) {
      if (redirects === MAX_REDIRECTS) throw new LinkPreviewError("Trop de redirections.");
      const next = normalizePreviewUrl(new URL(response.location, current).toString());
      if (current.protocol === "https:" && next.protocol === "http:") {
        throw new LinkPreviewError("Une redirection HTTPS vers HTTP a été bloquée.");
      }
      current = next;
      continue;
    }
    const isHtml = response.contentType === "text/html" || response.contentType === "application/xhtml+xml";
    const isImage = ["image/jpeg", "image/png", "image/webp", "image/avif"].includes(response.contentType);
    if ((kind === "html" && !isHtml) || (kind === "image" && !isImage)) {
      throw new LinkPreviewError("Le type de contenu distant n'est pas autorisé.");
    }
    return { url: current, contentType: response.contentType, body: response.body };
  }
  throw new LinkPreviewError("Le site distant n'a pas pu être chargé.");
}

function decodeHtmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|quot|apos|#39|lt|gt);/gi, (match, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === "amp") return "&";
    if (lower === "quot") return '"';
    if (lower === "apos" || lower === "#39") return "'";
    if (lower === "lt") return "<";
    if (lower === "gt") return ">";
    const numeric = lower.startsWith("#x") ? Number.parseInt(lower.slice(2), 16) : Number.parseInt(lower.slice(1), 10);
    return Number.isFinite(numeric) && numeric > 0 && numeric <= 0x10ffff ? String.fromCodePoint(numeric) : match;
  });
}

function cleanText(value: string | undefined, maxLength: number): string {
  return decodeHtmlEntities((value ?? "").replace(/<[^>]*>/g, " "))
    .replace(/[\u0000-\u001f\u007f]/g, " ")
    .replace(/\s+/g, " ").trim().slice(0, maxLength);
}

function parseAttributes(tag: string): Record<string, string> {
  const attributes: Record<string, string> = {};
  const pattern = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/g;
  for (const match of tag.matchAll(pattern)) attributes[match[1].toLowerCase()] = match[2] ?? match[3] ?? match[4] ?? "";
  return attributes;
}

export function parseOpenGraphMetadata(html: string, pageUrl: string): Omit<LinkPreviewMetadata, "requestedUrl" | "finalUrl"> {
  const head = html.match(/<head\b[^>]*>([\s\S]*?)<\/head>/i)?.[1] ?? html.slice(0, 128 * 1024);
  const meta: Record<string, string> = {};
  for (const tag of head.match(/<meta\b[^>]*>/gi) ?? []) {
    const attributes = parseAttributes(tag);
    const key = (attributes.property ?? attributes.name ?? "").toLowerCase();
    if (key && attributes.content && !meta[key]) meta[key] = attributes.content;
  }
  const titleTag = head.match(/<title\b[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "";
  const title = cleanText(meta["og:title"] ?? meta["twitter:title"] ?? titleTag, 180);
  const description = cleanText(meta["og:description"] ?? meta.description ?? meta["twitter:description"], 320);
  const siteName = cleanText(meta["og:site_name"], 100);
  let imageUrl: string | null = null;
  const imageCandidate = meta["og:image"] ?? meta["twitter:image"] ?? meta["twitter:image:src"];
  if (imageCandidate) {
    try {
      const parsed = normalizePreviewUrl(new URL(imageCandidate, pageUrl).toString());
      imageUrl = parsed.toString();
    } catch { imageUrl = null; }
  }
  return { title, description, siteName, imageUrl };
}

export async function fetchLinkPreview(urlValue: string): Promise<LinkPreviewMetadata> {
  const requested = normalizePreviewUrl(urlValue);
  const remote = await fetchRemote(requested.toString(), "html");
  const metadata = parseOpenGraphMetadata(remote.body.toString("utf8"), remote.url.toString());
  if (!metadata.title && !metadata.description) throw new LinkPreviewError("Cette page ne fournit pas de métadonnées de prévisualisation.");
  return {
    requestedUrl: requested.toString(),
    finalUrl: remote.url.toString(),
    title: metadata.title || remote.url.hostname,
    description: metadata.description,
    siteName: metadata.siteName || remote.url.hostname,
    imageUrl: metadata.imageUrl,
  };
}

export async function fetchLinkPreviewImage(urlValue: string): Promise<{ body: Buffer; contentType: string }> {
  const remote = await fetchRemote(urlValue, "image");
  return { body: remote.body, contentType: remote.contentType };
}
