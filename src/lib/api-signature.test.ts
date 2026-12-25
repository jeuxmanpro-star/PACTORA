import { describe, expect, it } from "vitest";
import { createWebhookSignature, verifyWebhookSignature } from "./api-signature";

const secret = "pactora_test_secret_with_at_least_32_bytes";
const payload = JSON.stringify({ event: "invoice.created", id: "inv_123" });

describe("webhook HMAC signatures", () => {
  it("creates a deterministic versioned signature", () => {
    expect(createWebhookSignature(secret, payload, { timestampSeconds: 1_800_000_000 }))
      .toMatch(/^t=1800000000,v1=[a-f0-9]{64}$/);
  });

  it("verifies the exact raw body within the timestamp window", () => {
    const header = createWebhookSignature(secret, payload, { timestampSeconds: 1_800_000_000 });
    expect(verifyWebhookSignature(header, secret, payload, { nowSeconds: 1_800_000_100 })).toBe(true);
  });

  it("rejects a modified payload", () => {
    const header = createWebhookSignature(secret, payload, { timestampSeconds: 1_800_000_000 });
    expect(verifyWebhookSignature(header, secret, payload + " ", { nowSeconds: 1_800_000_100 })).toBe(false);
  });

  it("rejects stale signatures", () => {
    const header = createWebhookSignature(secret, payload, { timestampSeconds: 1_800_000_000 });
    expect(verifyWebhookSignature(header, secret, payload, { nowSeconds: 1_800_000_600 })).toBe(false);
  });

  it("rejects malformed headers", () => {
    expect(verifyWebhookSignature("v1=bad", secret, payload, { nowSeconds: 1_800_000_000 })).toBe(false);
  });

  it("requires a sufficiently strong secret", () => {
    expect(() => createWebhookSignature("short", payload)).toThrow(/32 octets/);
  });
});
