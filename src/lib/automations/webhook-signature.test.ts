import { describe, expect, it } from "vitest";
import { decryptWebhookSecret, encryptWebhookSecret, generateWebhookSecret, signWebhookPayload, verifyWebhookSignature } from "./webhook-signature";

describe("PACTORA inbound webhook security", () => {
  it("encrypts secrets at rest and decrypts only with the application master key", () => {
    const secret = generateWebhookSecret();
    const masterKey = "test-service-role-key-that-is-long-enough";
    const encrypted = encryptWebhookSecret(secret, masterKey);
    expect(encrypted.secret_ciphertext).not.toContain(secret);
    expect(decryptWebhookSecret(encrypted, masterKey)).toBe(secret);
    expect(() => decryptWebhookSecret(encrypted, "another-different-master-key")).toThrow();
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
