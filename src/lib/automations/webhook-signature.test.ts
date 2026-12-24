import { describe, expect, it } from "vitest";
import { decryptWebhookSecretParts, encryptWebhookSecretParts } from "@/lib/webhooks/secret-crypto";
import { generateWebhookSecret, signWebhookPayload, verifyWebhookSignature } from "./webhook-signature";

describe("PACTORA inbound webhook security", () => {
  it("encrypts secrets at rest and decrypts only with the configured webhook key", () => {
    const secret = generateWebhookSecret();
    const previous = process.env.WEBHOOK_ENCRYPTION_KEY;
    process.env.WEBHOOK_ENCRYPTION_KEY = Buffer.alloc(32, 7).toString("base64");
    try {
      const encrypted = encryptWebhookSecretParts(secret);
      expect(encrypted.secret_ciphertext).not.toContain(secret);
      expect(decryptWebhookSecretParts(encrypted)).toBe(secret);
      const tampered = { ...encrypted, secret_tag: Buffer.alloc(16, 3).toString("hex") };
      expect(() => decryptWebhookSecretParts(tampered)).toThrow();
    } finally {
      if (previous === undefined) delete process.env.WEBHOOK_ENCRYPTION_KEY;
      else process.env.WEBHOOK_ENCRYPTION_KEY = previous;
    }
  });

  it("accepts a valid HMAC signature over timestamp and exact raw body", () => {
    const secret = generateWebhookSecret();
    const timestamp = "1798156800";
    const body = "{\"event\":\"invoice.paid\",\"amount\":12500}";
    const signature = "v1=" + signWebhookPayload(secret, timestamp, body);
    expect(verifyWebhookSignature(secret, timestamp, body, signature)).toBe(true);
  });

  it("rejects body tampering, timestamp tampering and malformed signatures", () => {
    const secret = generateWebhookSecret();
    const timestamp = "1798156800";
    const body = "{\"event\":\"invoice.paid\"}";
    const signature = "v1=" + signWebhookPayload(secret, timestamp, body);
    expect(verifyWebhookSignature(secret, timestamp, body + " ", signature)).toBe(false);
    expect(verifyWebhookSignature(secret, "1798156801", body, signature)).toBe(false);
    expect(verifyWebhookSignature(secret, timestamp, body, "v1=not-a-signature")).toBe(false);
  });
});
