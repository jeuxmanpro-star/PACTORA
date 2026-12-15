import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { z } from "zod";

export const SIGNING_TOKEN_BYTES = 32;
export const MAX_SIGNATURE_STROKES = 12;
export const MAX_SIGNATURE_POINTS_PER_STROKE = 150;

const normalizedPointSchema = z.object({
  x: z.number().finite().min(0).max(1),
  y: z.number().finite().min(0).max(1),
}).strict();

const drawnSignatureSchema = z.object({
  mode: z.literal("drawn"),
  strokes: z.array(z.array(normalizedPointSchema).min(2).max(MAX_SIGNATURE_POINTS_PER_STROKE))
    .min(1).max(MAX_SIGNATURE_STROKES),
}).strict();

const typedSignatureSchema = z.object({
  mode: z.literal("typed"),
  text: z.string().trim().min(2).max(120),
}).strict();

export const signaturePayloadSchema = z.discriminatedUnion("mode", [drawnSignatureSchema, typedSignatureSchema]);

export const signatureSubmissionSchema = z.object({
  signerName: z.string().trim().min(2).max(160),
  signerEmail: z.string().trim().email().max(254).transform((value) => value.toLowerCase()),
  consentToSign: z.literal(true),
  signature: signaturePayloadSchema,
}).strict();

export type SignaturePayload = z.infer<typeof signaturePayloadSchema>;
export type SignatureSubmission = z.infer<typeof signatureSubmissionSchema>;

export function createSigningToken(): string {
  return randomBytes(SIGNING_TOKEN_BYTES).toString("base64url");
}

export function hashSigningToken(token: string): string {
  if (!/^[A-Za-z0-9_-]{40,64}$/.test(token)) throw new Error("Invalid signing token format.");
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function isSigningTokenHashMatch(token: string, expectedHash: string): boolean {
  if (!/^[a-f0-9]{64}$/.test(expectedHash)) return false;
  let actualHash: string;
  try { actualHash = hashSigningToken(token); } catch { return false; }
  return timingSafeEqual(Buffer.from(actualHash, "hex"), Buffer.from(expectedHash, "hex"));
}

export function sha256Hex(content: Uint8Array): string {
  return createHash("sha256").update(content).digest("hex");
}
