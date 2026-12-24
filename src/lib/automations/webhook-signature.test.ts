import { describe, expect, it } from "vitest";
import { generateWebhookSecret, hashWebhookSecret, signWebhookPayload, verifyWebhookSignature } from "./webhook-signature";

describe("PACTORA inbound webhook signatures", () => {
  it("generates high-entropy secrets and stores only a digest", () => {
    const secret = generateWebhookSecret();
    expect(secret).toMatch(/^[A-Za-z0-9_-]{40,}$/);
    expect(hashWebhookSecret(secret)).toMatch(/^[a-f0-9]{64}$/);
    expect(hashWebhookSecret(secret)).not.toBe(secret);
  });

  it("accepts a valid HMAC signature over timestamp and exact raw body", () => {
    const secretHash = hashWebhookSecret(generateWebhookSecret());
    const timestamp = "1798156800";
    const body = '{"event":"invoice.paid","amount":12500}';
    const signature = "v1=" + signWebhookPayload(secretHash, timestamp, body);
    expect(verifyWebhookSignature(secretHash, timestamp, body, signature)).toBe(true);
  });

  it("rejects body tampering, timestamp tampering and malformed signatures", () => {
    const secretHash = hashWebhookSecret(generateWebhookSecret());
    const timestamp = "1798156800";
    const body = '{"event":"invoice.paid"}';
    const signature = "v1=" + signWebhookPayload(secretHash, timestamp, body);
    expect(verifyWebhookSignature(secretHash, timestamp, body + " ", signature)).toBe(false);
    expect(verifyWebhookSignature(secretHash, "1798156801", body, signature)).toBe(false);
    expect(verifyWebhookSignature(secretHash, timestamp, body, "v1=not-a-signature")).toBe(false);
  });
});
