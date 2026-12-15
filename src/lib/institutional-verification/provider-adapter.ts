import "server-only";

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";

const providerEventSchema = z.object({
  eventId: z.string().min(8).max(180),
  organizationId: z.string().uuid(),
  profileSubmittedAt: z.string().datetime({ offset: true }),
  providerSubject: z.string().min(1).max(180),
  decision: z.enum(["verified", "rejected", "needs_information"]),
  assuranceLevel: z.enum(["basic", "substantial", "high", "unknown"]),
  reasonCode: z.string().regex(/^[a-z0-9_.-]{1,80}$/).optional().default(""),
  checkedAt: z.string().datetime({ offset: true }),
  evidenceSha256: z.string().regex(/^[a-f0-9]{64}$/),
}).strict();

export type NormalizedVerificationEvent = z.infer<typeof providerEventSchema> & {
  payloadSha256: string;
  providerKey: "generic_hmac_v1";
};

export function normalizeAndVerifyProviderEvent(
  rawBody: string,
  headers: Headers,
  secret: string,
): NormalizedVerificationEvent | null {
  const provider = headers.get("x-pactora-provider");
  const timestamp = headers.get("x-pactora-timestamp") ?? "";
  const suppliedSignature = headers.get("x-pactora-signature") ?? "";
  if (provider !== "generic-hmac-v1" || !/^\d{10}$/.test(timestamp) || !/^v1=[a-f0-9]{64}$/.test(suppliedSignature)) return null;
  const timestampSeconds = Number(timestamp);
  if (!Number.isSafeInteger(timestampSeconds) || Math.abs(Date.now() / 1000 - timestampSeconds) > 300) return null;

  const expected = createHmac("sha256", secret).update(timestamp + "." + rawBody, "utf8").digest();
  const supplied = Buffer.from(suppliedSignature.slice(3), "hex");
  if (expected.length !== supplied.length || !timingSafeEqual(expected, supplied)) return null;

  let decoded: unknown;
  try { decoded = JSON.parse(rawBody); } catch { return null; }
  const parsed = providerEventSchema.safeParse(decoded);
  if (!parsed.success) return null;
  const checkedAt = Date.parse(parsed.data.checkedAt);
  if (!Number.isFinite(checkedAt) || checkedAt > Date.now() + 5 * 60_000 || checkedAt < Date.now() - 30 * 24 * 60 * 60_000) return null;
  return {
    ...parsed.data,
    payloadSha256: createHash("sha256").update(rawBody, "utf8").digest("hex"),
    providerKey: "generic_hmac_v1",
  };
}
