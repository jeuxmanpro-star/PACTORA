import "server-only";

import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { lookup, type LookupAddress } from "node:dns";
import ipaddr from "ipaddr.js";
import { Agent, fetch as undiciFetch } from "undici";
import { createWebhookSignature } from "@/lib/api-signature";

const MAX_RESPONSE_BYTES = 2048;

function encryptionKey(): Buffer {
  const encoded = process.env.WEBHOOK_ENCRYPTION_KEY || "";
  const key = Buffer.from(encoded, "base64");
  if (key.length !== 32) throw new Error("WEBHOOK_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  return key;
}

export function encryptWebhookSecret(secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

export function decryptWebhookSecret(value: string): string {
  const [ivPart, tagPart, encryptedPart, extra] = value.split(".");
  if (!ivPart || !tagPart || !encryptedPart || extra) throw new Error("Invalid encrypted webhook secret.");
  const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivPart, "base64url"));
  decipher.setAuthTag(Buffer.from(tagPart, "base64url"));
  return Buffer.concat([
    decipher.update(Buffer.from(encryptedPart, "base64url")),
    decipher.final(),
  ]).toString("utf8");
}

function isPublicAddress(address: string): boolean {
  if (!ipaddr.isValid(address)) return false;
  const parsed = ipaddr.process(address);
  return parsed.range() === "unicast";
}

async function readExcerpt(response: Response): Promise<string> {
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (size < MAX_RESPONSE_BYTES) {
      const { done, value } = await reader.read();
      if (done || !value) break;
      const part = value.subarray(0, MAX_RESPONSE_BYTES - size);
      chunks.push(part);
      size += part.byteLength;
      if (part.byteLength < value.byteLength) break;
    }
  } finally {
    await reader.cancel().catch(() => undefined);
  }
  return Buffer.concat(chunks).toString("utf8").replace(/[\\u0000-\\u0008\\u000b\\u000c\\u000e-\\u001f]/g, "");
}

function safeDestination(input: string): URL {
  const url = new URL(input);
  if (url.protocol !== "https:" || url.username || url.password || (url.port && url.port !== "443")) {
    throw new Error("Webhook destinations must use HTTPS on the standard port without credentials.");
  }
  if (!url.hostname || url.hostname.endsWith(".") || ipaddr.isValid(url.hostname)) {
    throw new Error("Webhook destination hostname is not allowed.");
  }
  return url;
}

export async function deliverWebhook(input: {
  url: string;
  encryptedSecret: string;
  deliveryId: string;
  eventId: string;
  eventType: string;
  payload: unknown;
}): Promise<{ ok: boolean; status: number | null; excerpt: string; error: string | null }> {
  const url = safeDestination(input.url);
  const resolved = await new Promise<LookupAddress[]>((resolve, reject) => {
    lookup(url.hostname, { all: true, verbatim: true }, (error, addresses) => {
      if (error) reject(error);
      else resolve(addresses);
    });
  });
  if (!resolved.length || resolved.some((entry) => !isPublicAddress(entry.address))) {
    throw new Error("Webhook hostname resolves to a non-public network address.");
  }

  const pinned = resolved[0];
  const pinnedLookup = ((
    _hostname: string,
    options: { all?: boolean },
    callback: (error: NodeJS.ErrnoException | null, address: string | { address: string; family: number }[], family?: number) => void,
  ) => {
    if (options?.all) callback(null, [{ address: pinned.address, family: pinned.family }]);
    else callback(null, pinned.address, pinned.family);
  }) as never;

  const dispatcher = new Agent({
    connect: { lookup: pinnedLookup },
    connections: 1,
    pipelining: 0,
  });

  try {
    const secret = decryptWebhookSecret(input.encryptedSecret);
    const body = JSON.stringify(input.payload);
    const signature = createWebhookSignature(secret, body);
    const response = await undiciFetch(url, {
      method: "POST",
      dispatcher,
      redirect: "manual",
      signal: AbortSignal.timeout(12_000),
      headers: {
        "content-type": "application/json",
        "user-agent": "PACTORA-Webhooks/1.0",
        "x-pactora-delivery": input.deliveryId,
        "x-pactora-event-id": input.eventId,
        "x-pactora-event": input.eventType,
        "x-pactora-signature": signature,
      },
      body,
    });
    const excerpt = await readExcerpt(response);
    const ok = response.status >= 200 && response.status < 300;
    return {
      ok,
      status: response.status,
      excerpt,
      error: ok ? null : response.status >= 300 && response.status < 400
        ? "Redirect responses are not followed."
        : `Webhook endpoint returned HTTP ${response.status}.`,
    };
  } catch (error) {
    return {
      ok: false,
      status: null,
      excerpt: "",
      error: error instanceof Error ? error.message.slice(0, 500) : "Webhook delivery failed.",
    };
  } finally {
    await dispatcher.close().catch(() => undefined);
  }
}
