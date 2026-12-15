import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  createSigningToken,
  hashSigningToken,
  isSigningTokenHashMatch,
  sha256Hex,
  signaturePayloadSchema,
  signatureSubmissionSchema,
} from "./signature";

describe("signing access tokens", () => {
  it("creates high-entropy URL-safe tokens and stores only a digest", () => {
    const token = createSigningToken();
    expect(token).toMatch(/^[A-Za-z0-9_-]{40,64}$/);
    expect(hashSigningToken(token)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashSigningToken(token)).not.toBe(token);
  });
  it("verifies a token digest without accepting malformed input", () => {
    const token = createSigningToken();
    const digest = hashSigningToken(token);
    expect(isSigningTokenHashMatch(token, digest)).toBe(true);
    expect(isSigningTokenHashMatch(createSigningToken(), digest)).toBe(false);
    expect(isSigningTokenHashMatch("not-a-token", digest)).toBe(false);
    expect(isSigningTokenHashMatch(token, "bad-digest")).toBe(false);
  });
  it("produces a SHA-256 digest for immutable document bytes", () => {
    const expected = createHash("sha256").update("PACTORA").digest("hex");
    expect(sha256Hex(new TextEncoder().encode("PACTORA"))).toBe(expected);
  });
});

describe("signature payload validation", () => {
  it("accepts normalized drawn strokes", () => {
    expect(signaturePayloadSchema.safeParse({
      mode: "drawn", strokes: [[{ x: 0, y: 0.5 }, { x: 1, y: 0.4 }]],
    }).success).toBe(true);
  });
  it("rejects out-of-bounds points, empty strokes and excessive strokes", () => {
    expect(signaturePayloadSchema.safeParse({
      mode: "drawn", strokes: [[{ x: -0.1, y: 0.5 }, { x: 1, y: 0.4 }]],
    }).success).toBe(false);
    expect(signaturePayloadSchema.safeParse({ mode: "drawn", strokes: [[]] }).success).toBe(false);
    expect(signaturePayloadSchema.safeParse({
      mode: "drawn", strokes: Array.from({ length: 13 }, () => [{ x: 0, y: 0 }, { x: 1, y: 1 }]),
    }).success).toBe(false);
  });
  it("accepts typed signatures and rejects missing consent or malformed identity", () => {
    const base = {
      signerName: "Awa Traoré", signerEmail: "AWA@example.test", consentToSign: true,
      signature: { mode: "typed" as const, text: "Awa Traoré" },
    };
    expect(signatureSubmissionSchema.parse(base).signerEmail).toBe("awa@example.test");
    expect(signatureSubmissionSchema.safeParse({ ...base, consentToSign: false }).success).toBe(false);
    expect(signatureSubmissionSchema.safeParse({ ...base, signerEmail: "invalid" }).success).toBe(false);
  });
});
