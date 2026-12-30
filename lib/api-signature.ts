import { createHmac, timingSafeEqual } from "node:crypto";

export type WebhookSignatureOptions = {
  timestampSeconds?: number;
};

export type WebhookVerificationOptions = {
  nowSeconds?: number;
  toleranceSeconds?: number;
};

const DEFAULT_TOLERANCE_SECONDS = 300;
const SIGNATURE_VERSION = "v1";

function assertSecret(secret: string): void {
  if (typeof secret !== "string" || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("La clé de signature doit contenir au moins 32 octets.");
  }
}

function digest(secret: string, timestamp: number, payload: string | Buffer): Buffer {
  return createHmac("sha256", secret).update(String(timestamp), "utf8").update(".", "utf8").update(payload).digest();
}

/**
 * Creates a versioned HMAC-SHA256 webhook signature.
 * The signed message is the exact timestamp + "." + raw request body.
 */
export function createWebhookSignature(
  secret: string,
  payload: string | Buffer,
  options: WebhookSignatureOptions = {},
): string {
  assertSecret(secret);
  const timestamp = options.timestampSeconds ?? Math.floor(Date.now() / 1000);
  if (!Number.isSafeInteger(timestamp) || timestamp < 0) {
    throw new Error("Horodatage de signature invalide.");
  }
  const signature = digest(secret, timestamp, payload).toString("hex");
  return `t=${timestamp},${SIGNATURE_VERSION}=${signature}`;
}

/**
 * Verifies a webhook signature using constant-time comparison and a bounded
 * timestamp window. Pass the unmodified raw request body, not parsed JSON.
 */
export function verifyWebhookSignature(
  header: string,
  secret: string,
  payload: string | Buffer,
  options: WebhookVerificationOptions = {},
): boolean {
  assertSecret(secret);
  if (typeof header !== "string" || header.length > 512) return false;

  const fields = header.split(",");
  if (fields.length !== 2) return false;
  const timestampField = fields[0].trim();
  const signatureField = fields[1].trim();
  const timestampMatch = /^t=(0|[1-9]\d*)$/.exec(timestampField);
  const signatureMatch = /^v1=([a-f0-9]{64})$/.exec(signatureField);
  if (!timestampMatch || !signatureMatch) return false;

  const timestamp = Number(timestampMatch[1]);
  if (!Number.isSafeInteger(timestamp)) return false;
  const now = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  const tolerance = options.toleranceSeconds ?? DEFAULT_TOLERANCE_SECONDS;
  if (!Number.isSafeInteger(now) || !Number.isSafeInteger(tolerance) || tolerance < 0) return false;
  if (Math.abs(now - timestamp) > tolerance) return false;

  const received = Buffer.from(signatureMatch[1], "hex");
  const expected = digest(secret, timestamp, payload);
  return received.length === expected.length && timingSafeEqual(received, expected);
}
